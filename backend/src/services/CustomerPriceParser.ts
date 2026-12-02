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

export type ItemKind = 'purchase' | 'net_price' | 'offer' | 'cited';

export type NoteKind = 'trip' | 'quotation' | 'project' | 'sample' | 'complaint' | 'conditions' | 'contact' | 'other';

export interface ParsedItem {
  kind: ItemKind;
  supplier_name: string | null;
  series: string | null;
  article: string | null;
  finish: string | null;
  size: string | null;
  thickness: string | null;
  article_code?: string | null;
  // Where the price comes from, as written in the file (LISTINO, FATTURATO, OFFERTA, TESTO QUOTAZIONI…)
  price_source?: string | null;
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
  kind: NoteKind;
  supplier_name: string | null;
  title: string;
  content: string;
  note_date?: string | null;
  // Sheet of the file the note was read from
  sheet?: string;
}

export interface ParsedSheet {
  name: string;
  type: 'items' | 'note' | 'empty' | 'skipped';
  kind?: ItemKind;
  // What the sheet holds, in words (new format: "Prezzi NOVABELL: 98 listino, 16 offerte…")
  label?: string;
  supplier_name: string | null;
  rows: number;
  notes?: number;
}

export interface ParsedWorkbook {
  // 'card' = the uniform client card (ANAGRAFICA, FATTURATO, PREZZI <brand>, PROGETTI, VIAGGI…); 'free' = any other file
  format: 'card' | 'free';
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

const NOTE_KIND: [RegExp, NoteKind][] = [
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
  if (isCardWorkbook(wb)) return parseCardWorkbook(wb);
  const out: ParsedWorkbook = { format: 'free', items: [], notes: [], sheets: [] };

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

// ---------- the uniform client card ----------
//
// The "scheda cliente razionalizzata" has always the same sheets:
//   ANAGRAFICA     facts + contacts (Tipo | Dato)
//   STATISTICHE    totals with formulas on FATTURATO → not imported, the app computes them
//   FATTURATO      one row per article: brand, price, special price, last price date, m2 per year
//   PREZZI <BRAND> 1) prices in force (derived from 2) → not imported, the app computes them
//                  2) full price history (FONTE = LISTINO | FATTURATO | OFFERTA | QUOTAZIONE)
//                  3) prices quoted inside texts (emails, trips, projects)
//   PROGETTI       1) table of projects  2) project notes (DATA | BRAND | TITOLO | TESTO)
//   VIAGGI, QUOTAZIONI, CAMPIONI, CONTESTAZIONI, CONDIZIONI, NOTE: DATA | BRAND | TITOLO | TESTO

type CardKey = keyof ParsedItem | 'year' | 'origin' | 'text' | 'title' | 'development' | 'skip';

const CARD_HEADERS: Record<string, CardKey> = {
  'BRAND': 'supplier_name', 'MARCA': 'supplier_name', 'FORNITORE': 'supplier_name',
  'SERIE': 'series', 'ARTICOLO': 'article', 'FINITURA': 'finish', 'FORMATO': 'size',
  'SPESSORE': 'thickness', 'SPESS': 'thickness', 'CODICE': 'article_code',
  'PREZZO NETTO €': 'price', 'PREZZO NETTO': 'price', 'PREZZO €': 'price', 'PREZZO': 'price', 'PREZZO RILEVATO €': 'price',
  'PREZZO SPECIALE €': 'project_price', 'PREZZO SPECIALE PROMO €': 'project_price', 'PREZZO SPECIALE': 'project_price',
  'UM': 'unit', 'U M': 'unit',
  'ULTIMA DATA PREZZO': 'date', 'DATA': 'date',
  'TOTALE M2': 'skip', 'TOTALE €': 'total_amount', 'TOTALE': 'total_amount',
  'NOTE': 'notes', 'FOGLIO ORIGINE': 'origin', 'TIPO': 'offer_type', 'FONTE': 'price_source',
  'QUANTITA': 'quantity_text', 'PROGETTO': 'project_name', 'N PROGETTO': 'project_number',
  'FASE': 'project_phase', 'SVILUPPO': 'development', 'CONSEGNA PREVISTA': 'delivery_date',
  'TESTO ORIGINALE': 'text', 'TESTO': 'text', 'TITOLO VISITA': 'title', 'TITOLO': 'title',
  'ALTRI PREZZI REGISTRATI STORICO': 'skip',
};

type CardCols = Map<number, { key: CardKey; year?: string }>;

function cardHeader(row: any[] | undefined): CardCols | null {
  if (!row) return null;
  const cols: CardCols = new Map();
  row.forEach((cell, c) => {
    if (typeof cell !== 'string') return;
    const h = norm(cell);
    const y = h.match(YEAR_RE);
    if (y) { cols.set(c, { key: 'year', year: y[1] }); return; }
    const key = CARD_HEADERS[h];
    if (key) cols.set(c, { key });
  });
  const keys = new Set([...cols.values()].map(v => v.key));
  const table = ['series', 'article', 'size', 'price'].filter(k => keys.has(k as CardKey)).length >= 2;
  const textTable = keys.has('text');
  return table || textTable ? cols : null;
}

const NO_DATA = /^(NESSUN DATO|—|-)/i;
const SECTION = /^\s*(\d)\)\s/;

type Rec = Partial<Record<CardKey, any>> & { years?: Record<string, number> };

function record(row: any[], cols: CardCols): Rec | null {
  const r: Rec = {};
  let any = false;
  cols.forEach((col, c) => {
    const v = row[c];
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return;
    any = true;
    if (col.key === 'year') {
      const q = toNumber(v);
      if (q) r.years = { ...(r.years || {}), [col.year!]: q };
    } else if (col.key !== 'skip') {
      (r as any)[col.key] = v;
    }
  });
  return any ? r : null;
}

const plainNumber = (v: any): number | null => (v !== null && v !== undefined && isPlainNumber(v) ? toNumber(v) : null);

function cardItem(r: Rec, kind: ItemKind, sheet: string, brand: string | null): ParsedItem {
  const notes: string[] = [];
  const price = plainNumber(r.price);
  if (price === null && r.price) notes.push(String(text(r.price)));
  let projectPrice = plainNumber(r.project_price);
  let projectName = text(r.project_name);
  // PROGETTO holding only a number is the project price (e.g. THERMAE "10.5")
  if (projectName && plainNumber(projectName) !== null && /^\s*€?\s*\d[\d.,]*\s*€?\s*$/.test(projectName)) {
    if (projectPrice === null) projectPrice = plainNumber(projectName);
    projectName = null;
  }
  const date = toIsoDate(r.date);
  if (r.date && !date) notes.push(`Data nel file: ${text(r.date)}`);
  const delivery = toIsoDate(r.delivery_date);
  if (r.delivery_date && !delivery) notes.push(`Consegna: ${text(r.delivery_date)}`);
  if (r.notes) notes.push(String(text(r.notes)));
  if (r.text) notes.push(String(r.text).trim());
  const phase = [text(r.project_phase), text(r.development)].filter(Boolean).join(' · ') || null;
  const qty = text(r.quantity_text);
  return {
    kind,
    supplier_name: upper(r.supplier_name) || brand,
    series: upper(r.series), article: upper(r.article), finish: upper(r.finish),
    size: normalizeSize(r.size), thickness: normalizeThickness(r.thickness),
    article_code: text(r.article_code),
    price_source: upper(r.price_source),
    price, project_price: projectPrice,
    unit: text(r.unit) || 'm2',
    date,
    quantities: r.years && Object.keys(r.years).length ? r.years : null,
    quantity_text: qty && /^\d+(\.0+)?$/.test(qty) ? `${Number(qty)} m2` : qty,
    total_amount: plainNumber(r.total_amount),
    offer_type: upper(r.offer_type),
    project_name: projectName ? projectName.toUpperCase() : null,
    project_number: text(r.project_number),
    project_phase: phase,
    delivery_date: delivery,
    notes: notes.length ? notes.join(' — ') : null,
    sheet_name: sheet,
  };
}

const itemKey = (i: ParsedItem) => [i.supplier_name, i.series, i.article, i.finish, i.size, i.thickness].map(v => (v || '').toUpperCase()).join('|');

/** Fills the empty fields of a with the ones of b; true when a gained something. */
function mergeInto(a: ParsedItem, b: ParsedItem) {
  for (const k of Object.keys(b) as (keyof ParsedItem)[]) {
    if ((a[k] === null || a[k] === undefined) && b[k] !== null && b[k] !== undefined) (a as any)[k] = b[k];
  }
  if (b.notes && a.notes && !a.notes.includes(b.notes)) a.notes = `${a.notes} — ${b.notes}`;
}

const NOTE_SHEETS: [RegExp, NoteKind][] = [
  [/VIAGG|VISIT|TRIP/, 'trip'],
  [/QUOTAZ|QUOTAT/, 'quotation'],
  [/PROGETT|PROJECT/, 'project'],
  [/CAMPION|SAMPLE/, 'sample'],
  [/CONTESTAZ|RECLAM|COMPLAIN/, 'complaint'],
  [/CONDIZION|PAGAMENT|TERMS/, 'conditions'],
  [/ANAGRAF|CONTATT/, 'contact'],
];

function brandOfPriceSheet(name: string): string | null {
  const b = norm(name).replace(/^PREZZI\s*/, '').trim();
  return !b || /SENZA BRAND|^N D$|NESSUN/.test(b) ? null : b;
}

/** A note row (DATA | BRAND | TITOLO | TESTO) → note; null when empty. */
function cardNote(r: Rec, kind: NoteKind, sheet: string): ParsedNote | null {
  const content = r.text !== undefined && r.text !== null ? String(r.text).replace(/\r/g, '').trim() : '';
  if (!content || NO_DATA.test(content)) return null;
  const date = toIsoDate(r.date);
  const firstLine = content.split('\n').map(l => l.trim()).find(Boolean) || sheet;
  const title = text(r.title) || (firstLine.length > 90 ? `${firstLine.slice(0, 87)}…` : firstLine);
  return { kind, supplier_name: upper(r.supplier_name), title, content, note_date: date, sheet };
}

export function isCardWorkbook(wb: XLSX.WorkBook): boolean {
  const names = wb.SheetNames.map(n => norm(n));
  if (!names.includes('FATTURATO')) return false;
  return wb.SheetNames.some(n => {
    if (!/^PREZZI\b/.test(norm(n))) return false;
    const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[n], { header: 1, raw: true, defval: null });
    return rows.some(r => typeof r?.[0] === 'string' && /^\s*2\)\s*STORICO/i.test(r[0]));
  });
}

export function parseCardWorkbook(wb: XLSX.WorkBook): ParsedWorkbook {
  const out: ParsedWorkbook = { format: 'card', items: [], notes: [], sheets: [] };
  const purchases: ParsedItem[] = [];
  const invoiced: ParsedItem[] = [];    // FATTURATO rows of the price history, merged into the purchases
  const offers: ParsedItem[] = [];
  const projectRows: ParsedItem[] = [];
  const counts = (list: string[]) => {
    const m = new Map<string, number>();
    list.forEach(x => m.set(x, (m.get(x) || 0) + 1));
    return [...m.entries()].map(([k, n]) => `${n} ${k}`).join(', ');
  };

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
    const sheet = norm(name);
    const filled = rows.filter(r => (r || []).some(v => text(v)));
    const noteKind = NOTE_SHEETS.find(([re]) => re.test(sheet))?.[1] || 'other';

    if (sheet === 'STATISTICHE') {
      out.sheets.push({ name, type: 'skipped', label: 'Calcolate dall’app sul fatturato', supplier_name: null, rows: 0 });
      continue;
    }

    if (sheet === 'ANAGRAFICA') {
      const lines: string[] = [];
      let inContacts = false;
      for (const r of rows) {
        if (!r) continue;
        if (norm(r[0]) === 'TIPO' && norm(r[1]) === 'DATO') { inContacts = true; continue; }
        if (inContacts && text(r[1]) && !NO_DATA.test(String(text(r[1]))) && !NO_DATA.test(String(text(r[0]) || ''))) {
          lines.push(text(r[0]) ? `${text(r[0])}: ${text(r[1])}` : String(text(r[1])));
        }
      }
      if (lines.length) out.notes.push({ kind: 'contact', supplier_name: null, title: 'Dati anagrafici e contatti', content: lines.join('\n'), sheet: name });
      out.sheets.push({ name, type: lines.length ? 'note' : 'skipped', label: lines.length ? `${lines.length} contatti` : 'Riepilogo: calcolato dall’app', supplier_name: null, rows: lines.length, notes: lines.length ? 1 : 0 });
      continue;
    }

    // Walk the sheet: a "n) …" line opens a section, the next header row says what its rows are
    let section = 0;
    let cols: CardCols | null = null;
    const itemsHere: ParsedItem[] = [];
    const notesHere: ParsedNote[] = [];
    const loose: any[][] = [];
    const brand = /^PREZZI\b/.test(sheet) ? brandOfPriceSheet(name) : null;

    rows.forEach((row, idx) => {
      if (!row || !row.some(v => text(v))) return;
      if (idx < 2) return;                                   // title + description of the sheet
      const first = typeof row[0] === 'string' ? row[0] : '';
      const sec = first.match(SECTION);
      if (sec) { section = Number(sec[1]); cols = null; return; }
      if (/^GIALLO\b/i.test(first.trim())) return;
      const h = cardHeader(row);
      if (h) { cols = h; return; }
      if (!cols) { loose.push(row); return; }
      const r = record(row, cols);
      if (!r) return;
      const isTextRow = [...cols.values()].some(c => c.key === 'text') && ![...cols.values()].some(c => c.key === 'series');

      if (isTextRow) {
        if (/^PREZZI\b/.test(sheet)) {
          // 3) prices quoted inside texts
          const it = cardItem({ ...r, text: undefined, notes: r.text }, 'cited', name, brand);
          if (it.price !== null || it.notes) itemsHere.push(it);
        } else {
          const n = cardNote(r, noteKind, name);
          if (n) notesHere.push(n);
        }
        return;
      }

      if (/^PREZZI\b/.test(sheet)) {
        if (section === 1) return;                           // prices in force: computed by the app
        const src = norm(r.price_source);
        const kind: ItemKind = src.startsWith('FATTURAT') ? 'purchase' : (src.startsWith('OFFERT') || src.startsWith('QUOTAZ')) ? 'offer' : 'net_price';
        const it = cardItem(r, kind, name, brand);
        if (!it.series && !it.article && it.price === null) return;
        if (kind === 'purchase') invoiced.push(it); else itemsHere.push(it);
        return;
      }

      if (sheet === 'FATTURATO') {
        const it = cardItem(r, 'purchase', name, null);
        if (!it.article && !it.finish && !it.size && it.price === null) return;   // brand/series heading row
        itemsHere.push(it);
        return;
      }

      if (/PROGETT/.test(sheet)) {
        const it = cardItem(r, 'offer', name, null);
        if (!it.offer_type) it.offer_type = 'PROGETTO';
        if (!it.price_source) it.price_source = 'PROGETTO';
        if (it.price !== null && (it.series || it.article)) { projectRows.push(it); itemsHere.push(it); }
        else loose.push(row.filter(v => text(v)));
        return;
      }

      // any other table: keep the row as text
      loose.push(row);
    });

    if (sheet === 'FATTURATO') purchases.push(...itemsHere);
    else if (/^PREZZI\b/.test(sheet)) { offers.push(...itemsHere.filter(i => i.kind === 'offer')); out.items.push(...itemsHere.filter(i => i.kind !== 'offer')); }
    else if (/PROGETT/.test(sheet)) { /* project rows are added with the offers below */ }
    else out.items.push(...itemsHere);
    out.notes.push(...notesHere);

    const looseText = sheetToText(loose.filter(r => !r.every(v => !text(v) || NO_DATA.test(String(text(v)))))).trim();
    if (looseText) {
      out.notes.push({ kind: noteKind, supplier_name: null, title: `${name.trim()} – altre informazioni`, content: looseText, sheet: name });
    }

    const nItems = itemsHere.length + (/^PREZZI\b/.test(sheet) ? invoiced.filter(i => i.sheet_name === name).length : 0);
    const nNotes = notesHere.length + (looseText ? 1 : 0);
    const KIND_WORDS: Record<ItemKind, string> = { purchase: 'acquistati', net_price: 'listino', offer: 'offerte', cited: 'prezzi nei testi' };
    const label = [
      itemsHere.length ? counts(itemsHere.map(i => KIND_WORDS[i.kind])) : '',
      /^PREZZI\b/.test(sheet) && invoiced.some(i => i.sheet_name === name) ? `${invoiced.filter(i => i.sheet_name === name).length} prezzi fatturati (uniti al fatturato)` : '',
      nNotes ? `${nNotes} ${nNotes === 1 ? 'nota' : 'note'}` : '',
    ].filter(Boolean).join(', ');
    out.sheets.push({
      name,
      type: nItems ? 'items' : nNotes ? 'note' : 'empty',
      kind: sheet === 'FATTURATO' ? 'purchase' : undefined,
      label: label || (filled.length <= 4 ? 'Nessun dato' : ''),
      supplier_name: brand,
      rows: nItems,
      notes: nNotes,
    });
  }

  // FATTURATO rows of the price history: their special/project price and notes go on the purchase
  const byKey = new Map<string, ParsedItem>();
  purchases.forEach(p => { if (!byKey.has(itemKey(p))) byKey.set(itemKey(p), p); });
  for (const h of invoiced) {
    const p = byKey.get(itemKey(h));
    if (p) {
      if (p.project_price === null && h.project_price !== null) p.project_price = h.project_price;
      if (h.notes && !(p.notes || '').includes(h.notes)) p.notes = p.notes ? `${p.notes} — ${h.notes}` : h.notes;
      if (!p.date && h.date) p.date = h.date;
      if (!p.price_source) p.price_source = 'FATTURATO';
    } else {
      purchases.push(h);
      byKey.set(itemKey(h), h);
    }
  }
  purchases.forEach(p => { if (!p.price_source) p.price_source = 'FATTURATO'; });
  out.items.unshift(...purchases);

  // Offers: the same offer is in PROGETTI and in PREZZI <brand>; keep one, with all the fields
  const seen = new Map<string, ParsedItem>();
  for (const o of [...projectRows, ...offers]) {
    const k = `${itemKey(o)}|${o.price}|${o.date || ''}`;
    const prev = seen.get(k);
    if (prev) { mergeInto(prev, o); continue; }
    seen.set(k, o);
    out.items.push(o);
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
