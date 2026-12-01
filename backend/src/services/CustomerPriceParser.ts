import * as XLSX from 'xlsx';

/**
 * Reads a client's price workbook (one file per client, e.g. "HAFARY PTE LTD.xlsm")
 * and turns every sheet into uniform rows for the "Prezzi clienti" card:
 *  - a sheet with a header row (SERIE, FORMATO, PREZZO, ...) becomes rows:
 *      purchases (FATTURATO: supplier, last shipment, m2 per year),
 *      net prices (LISTINO <supplier>) or offers (OFFERTE <supplier>);
 *  - a sheet without one (QUOTAZIONI, PROGETTI ...) becomes a text note.
 * Text found around the table of a structured sheet is kept as a note too.
 */

export type ItemKind = 'purchase' | 'net_price' | 'offer';

export interface ParsedItem {
  kind: ItemKind;
  supplier_name: string | null;
  series: string | null;
  article: string | null;
  finish: string | null;
  size: string | null;
  thickness: string | null;
  price: number | null;
  project_price: number | null;
  unit: string | null;
  date: string | null;
  quantities: Record<string, number> | null;
  quantity_text: string | null;
  total_amount: number | null;
  offer_type: string | null;
  project_name: string | null;
  project_number: string | null;
  project_phase: string | null;
  delivery_date: string | null;
  notes: string | null;
  sheet_name: string;
}

export interface ParsedNote {
  kind: 'quotation' | 'project' | 'other';
  supplier_name: string | null;
  title: string;
  content: string;
}

export interface ParsedSheet {
  name: string;
  type: 'items' | 'note' | 'empty';
  kind?: ItemKind;
  supplier_name: string | null;
  rows: number;
}

export interface ParsedWorkbook {
  items: ParsedItem[];
  notes: ParsedNote[];
  sheets: ParsedSheet[];
}

type Field = keyof Omit<ParsedItem, 'kind' | 'quantities' | 'sheet_name'> | 'year';

const norm = (s: any) => String(s ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ /g, ' ')
  .toUpperCase().replace(/[^A-Z0-9€]+/g, ' ').trim();

// Header names, after norm(), that identify each field
const HEADERS: [Field, string[]][] = [
  ['project_price', ['PREZZO PROGETTO', 'PROJECT PRICE', 'PROJECT', 'PREZZO PROJECT']],
  ['project_number', ['NUMERO PROGETTO', 'N PROGETTO', 'NR PROGETTO', 'PROJECT NUMBER']],
  ['project_phase', ['FASE DEL PROGETTO', 'FASE PROGETTO', 'SVILUPPO DEL PROGETTO', 'SVILUPPO PROGETTO', 'STATO PROGETTO']],
  ['project_name', ['PROGETTO', 'NOME PROGETTO', 'PROJECT NAME']],
  ['delivery_date', ['CONSEGNA PREVISTA', 'CONSEGNA', 'DELIVERY']],
  ['date', ['ULTIM DATA SPED', 'ULTIMA DATA SPED', 'ULTIMA DATA SPEDIZIONE', 'ULTIMA SPEDIZIONE', 'DATA ULTIMA SPEDIZIONE', 'ULTIMO ACQUISTO', 'DATA', 'DATE']],
  ['supplier_name', ['FORNITORE', 'AZIENDA', 'BRAND', 'MARCA', 'SUPPLIER', 'PRODUTTORE']],
  ['series', ['SERIE', 'COLLEZIONE', 'COLLECTION', 'SERIES', 'LINEA']],
  ['article', ['ARTICOLO', 'COLORE', 'COLOR', 'COLOUR', 'ITEM', 'PRODOTTO', 'DESCRIZIONE', 'CODICE']],
  ['finish', ['FINITURA', 'FINISH', 'SUPERFICIE']],
  ['size', ['FORMATO', 'SIZE', 'DIMENSIONE', 'DIMENSIONI', 'MISURA']],
  ['thickness', ['SPESSORE MM', 'SPESSORE', 'SPESS MM', 'SPESS', 'THICKNESS', 'SP']],
  ['price', ['PREZZO NETTO', 'PREZZO', 'NET PRICE', 'PRICE', '€', 'EUR', 'EURO', 'PREZZO €']],
  ['unit', ['U M', 'UM', 'UNITA', 'UNITA DI MISURA', 'UNIT']],
  ['quantity_text', ['QUANTITA', 'QTY', 'QUANTITY', 'Q TA', 'QTA']],
  ['total_amount', ['TOTAL AMOUNT', 'TOTALE', 'IMPORTO', 'TOTAL']],
  ['offer_type', ['TIPO OFFERTA', 'TIPO', 'PROMOZIONALE']],
  ['notes', ['NOTE', 'NOTES', 'COMMENTI']],
];

const YEAR_RE = /^((?:19|20)\d\d)(?: (?:M2|MQ|PZ|ML|QTA|QTY|SQM))?$/;

function headerField(cell: any): { field: Field; year?: string } | null {
  if (typeof cell === 'number' && cell >= 1990 && cell <= 2100 && Number.isInteger(cell)) return { field: 'year', year: String(cell) };
  if (typeof cell !== 'string') return null;
  const h = norm(cell);
  if (!h) return null;
  const y = h.match(YEAR_RE);
  if (y) return { field: 'year', year: y[1] };
  for (const [field, names] of HEADERS) if (names.includes(h)) return { field };
  return null;
}

type Columns = Map<number, { field: Field; year?: string }>;

/** Finds the header row among the first rows: the one naming the most known fields. */
function findHeader(rows: any[][]): { index: number; columns: Columns } | null {
  let best: { index: number; columns: Columns } | null = null;
  for (let r = 0; r < Math.min(rows.length, 8); r++) {
    const columns: Columns = new Map();
    const used = new Set<string>();
    (rows[r] || []).forEach((cell, c) => {
      const f = headerField(cell);
      if (!f) return;
      const key = f.field === 'year' ? `y${f.year}` : f.field;
      if (used.has(key)) {
        // a second column of the same kind (e.g. PROMOZIONALE after TIPO OFFERTA): keep it in the notes
        if (f.field !== 'year') columns.set(c, { field: 'notes' });
        return;
      }
      used.add(key);
      columns.set(c, f);
    });
    const known = [...columns.values()].filter(f => ['series', 'article', 'size', 'price', 'finish', 'supplier_name'].includes(f.field)).length;
    if (known >= 2 && (!best || columns.size > best.columns.size)) best = { index: r, columns };
  }
  return best;
}

// ---------- value helpers ----------

function formatDay(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

const text = (v: any): string | null => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return formatDay(v);
  const s = String(v).replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s : null;
};

/** Date, Excel serial or "dd/mm/yyyy" → "YYYY-MM-DD"; null when not a plausible date. */
export function toIsoDate(v: any): string | null {
  if (v === null || v === undefined || v === '') return null;
  let d: Date | null = null;
  if (v instanceof Date) d = v;
  else if (typeof v === 'number' && v > 20000 && v < 80000) {
    const p = XLSX.SSF.parse_date_code(v);
    if (p) d = new Date(Date.UTC(p.y, p.m - 1, p.d));
  } else if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
    const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) { const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1]))); }
    else if (iso) d = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  }
  if (!d || isNaN(d.getTime())) return null;
  // cellDates gives local midnight: round to the nearest day
  const day = new Date(Math.round(d.getTime() / 86400000) * 86400000);
  const y = day.getUTCFullYear();
  if (y < 1990 || y > 2100) return null;
  return day.toISOString().slice(0, 10);
}

/** 14.5, "14,50", "€ 13,71" → number; null when there is no number. */
export function toNumber(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).replace(/ /g, ' ');
  const m = s.match(/-?\d[\d.,']*/);
  if (!m) return null;
  let n = m[0].replace(/'/g, '').replace(/[.,]$/, '');
  if (n.includes(',') && n.includes('.')) {
    n = n.lastIndexOf(',') > n.lastIndexOf('.') ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
  } else if (n.includes(',')) {
    n = /^\d{1,3}(,\d{3})+$/.test(n) ? n.replace(/,/g, '') : n.replace(',', '.');
  }
  const x = Number(n);
  return isFinite(x) ? x : null;
}

/** "60X120", "60 x 120 " → "60x120" */
export function normalizeSize(v: any): string | null {
  const s = text(v);
  if (!s) return null;
  return s.replace(/\s*[xX×*]\s*/g, 'x').toLowerCase();
}

/** 9, "6MM", "6 mm", "2 CM" → "9 mm", "6 mm", "20 mm" */
export function normalizeThickness(v: any): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return `${v} mm`;
  const s = String(v).trim();
  const m = s.replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(MM|CM)?$/i);
  if (!m) return s || null;
  const n = Number(m[1]) * (m[2] && m[2].toUpperCase() === 'CM' ? 10 : 1);
  return `${Number(n.toFixed(2))} mm`;
}

const upper = (v: any): string | null => {
  const s = text(v);
  return s ? s.toUpperCase() : null;
};

const isPlainNumber = (v: any) => typeof v === 'number' || /^\s*€?\s*-?\d[\d.,]*\s*€?\s*$/.test(String(v));

// ---------- sheets ----------

const SHEET_KIND: [RegExp, ItemKind][] = [
  [/OFFERT|OFFER|PREVENTIV/, 'offer'],
  [/LISTIN|PRICE ?LIST|NETTI|NET PRICE/, 'net_price'],
  [/FATTURAT|ACQUIST|VENDUT|STORIC|SALES|PURCHAS/, 'purchase'],
];

const NOTE_KIND: [RegExp, ParsedNote['kind']][] = [
  [/QUOTAZ|QUOTAT|QUOTE/, 'quotation'],
  [/PROGETT|PROJECT/, 'project'],
];

/** Removes the words that say what the sheet is, leaving the supplier ("LISTINO NOVABELL" → "NOVABELL"). */
export function supplierFromSheetName(name: string): string | null {
  const rest = norm(name)
    .replace(/\b(LISTINO|LISTINI|OFFERTE|OFFERTA|OFFERS?|QUOTAZIONI|QUOTAZIONE|PROGETTI|PROGETTO|PROJECTS?|FATTURATO|PREZZI|NETTI|NETTO|PRICE|LIST)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return rest || null;
}

function sheetToText(rows: any[][]): string {
  const lines: string[] = [];
  for (const row of rows) {
    const parts = (row || []).map(text).filter(Boolean) as string[];
    if (parts.length) lines.push(parts.join('  ·  '));
    else if (lines.length && lines[lines.length - 1] !== '') lines.push('');
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

const TEXT_FIELDS = new Set<Field>(['quantity_text', 'project_name', 'project_phase', 'offer_type', 'project_number', 'unit']);

export function parseCustomerWorkbook(buffer: Buffer): ParsedWorkbook {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const out: ParsedWorkbook = { items: [], notes: [], sheets: [] };

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
    const nonEmpty = rows.filter(r => (r || []).some(v => text(v)));
    if (!nonEmpty.length) { out.sheets.push({ name, type: 'empty', supplier_name: null, rows: 0 }); continue; }

    const upperName = norm(name);
    const header = findHeader(rows);
    const sheetSupplier = supplierFromSheetName(name);

    if (!header) {
      const kind = NOTE_KIND.find(([re]) => re.test(upperName))?.[1] || 'other';
      out.notes.push({ kind, supplier_name: sheetSupplier, title: name.trim(), content: sheetToText(rows) });
      out.sheets.push({ name, type: 'note', supplier_name: sheetSupplier, rows: nonEmpty.length });
      continue;
    }

    const fields = [...header.columns.values()];
    const hasYears = fields.some(f => f.field === 'year');
    const hasSupplierCol = fields.some(f => f.field === 'supplier_name');
    const kind: ItemKind = SHEET_KIND.find(([re]) => re.test(upperName))?.[1]
      || (hasYears || hasSupplierCol ? 'purchase' : 'net_price');

    const loose: any[][] = []; // text outside the table, kept as a note
    let count = 0;
    rows.forEach((row, r) => {
      if (r === header.index) return;
      if (!row || !row.some(v => text(v))) return;
      if (r < header.index) { loose.push(row); return; }

      const item: ParsedItem = {
        kind, supplier_name: null, series: null, article: null, finish: null, size: null, thickness: null,
        price: null, project_price: null, unit: null, date: null, quantities: null, quantity_text: null,
        total_amount: null, offer_type: null, project_name: null, project_number: null, project_phase: null,
        delivery_date: null, notes: null, sheet_name: name,
      };
      const outside: any[] = [];
      const notes: string[] = [];

      row.forEach((v, c) => {
        if (!text(v)) return;
        const f = header.columns.get(c);
        if (!f) { outside.push(v); return; }
        switch (f.field) {
          case 'year': {
            const q = toNumber(v);
            if (q !== null && q !== 0) item.quantities = { ...(item.quantities || {}), [f.year!]: q };
            break;
          }
          case 'price': case 'project_price': case 'total_amount': {
            const n = isPlainNumber(v) ? toNumber(v) : null;
            if (n !== null) (item as any)[f.field] = n;
            else notes.push(String(text(v)));
            break;
          }
          case 'date': case 'delivery_date': {
            const d = toIsoDate(v);
            if (d) (item as any)[f.field] = d;
            else notes.push(`${f.field === 'date' ? 'Data' : 'Consegna'} non valida nel file: ${text(v)}`);
            break;
          }
          case 'size': item.size = normalizeSize(v); break;
          case 'thickness': item.thickness = normalizeThickness(v); break;
          case 'notes': notes.push(String(text(v))); break;
          default: (item as any)[f.field] = TEXT_FIELDS.has(f.field) ? text(v) : upper(v);
        }
      });

      const described = [item.series, item.article, item.finish, item.size].filter(Boolean).length;
      // A line with only some text (e.g. a quotation written under the table) is a note
      if (!described || (described === 1 && item.price === null && !item.quantities && !item.size)) {
        loose.push(row);
        return;
      }
      if (outside.length) {
        // cells outside the table on a real row: usually loose notes next to it
        loose.push(outside);
      }
      if (notes.length) item.notes = notes.join(' — ');
      if (!item.supplier_name) item.supplier_name = sheetSupplier;
      if (!item.unit) item.unit = 'm2';
      out.items.push(item);
      count++;
    });

    out.sheets.push({ name, type: 'items', kind, supplier_name: hasSupplierCol ? null : sheetSupplier, rows: count });
    const content = sheetToText(loose);
    if (content.trim()) {
      out.notes.push({ kind: kind === 'offer' ? 'quotation' : 'other', supplier_name: sheetSupplier, title: `${name.trim()} – altre informazioni`, content });
    }
  }
  return out;
}

// ---------- supplier matching ----------

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const compact = (s: string) => norm(s)
  .replace(/\b(SPA|SRL|S P A|S R L|LTD|PTE|GROUP|CERAMICHE|CERAMICA|INDUSTRIE)\b/g, '')
  .replace(/[^A-Z0-9]/g, '');

/**
 * Finds the company whose name matches a supplier written in a file: same name,
 * a name word equal to it ("FIANDRE" → "Fiandre Architectural Surfaces"),
 * or a single company one typo away ("NOBABELL" → "Novabell").
 */
export function matchCompany<T extends { id: string; name: string }>(name: string | null, companies: T[]): T | null {
  if (!name) return null;
  const key = compact(name);
  if (key.length < 3) return null;
  const list = companies.map(c => ({ c, key: compact(c.name), words: norm(c.name).split(' ') })).filter(x => x.key);
  const exact = list.filter(x => x.key === key);
  if (exact.length === 1) return exact[0].c;
  const word = list.filter(x => x.words.includes(norm(name)) || x.key.startsWith(key));
  if (word.length === 1) return word[0].c;
  // "LUPI" → "Antoniolupi"
  const inside = key.length >= 4 ? list.filter(x => x.key.includes(key)) : [];
  if (inside.length === 1) return inside[0].c;
  const close = list.filter(x => levenshtein(x.key, key) <= (key.length >= 6 ? 2 : 1));
  if (close.length === 1) return close[0].c;
  return null;
}
