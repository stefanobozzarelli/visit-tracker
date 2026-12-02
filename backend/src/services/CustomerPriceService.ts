import { AppDataSource } from '../config/database';
import { CustomerPriceItem } from '../entities/CustomerPriceItem';
import { CustomerPriceNote } from '../entities/CustomerPriceNote';
import { CustomerPriceImport } from '../entities/CustomerPriceImport';
import { isPriceType, priceTypeFromText } from '../utils/priceTypes';
import { parseCustomerWorkbook, matchCompany, normalizeSize, normalizeThickness, toIsoDate, toNumber, ParsedItem, ParsedNote } from './CustomerPriceParser';

/**
 * Kept for the API: the invoices loaded in Amministrazione count from any date
 * (Stefano, 2026-12-02), next to the Excel history.
 */
export const INVOICE_START = '2027-01-01';

const KINDS = ['purchase', 'net_price', 'offer', 'cited'];
const NOTE_KINDS = ['trip', 'quotation', 'project', 'sample', 'complaint', 'conditions', 'contact', 'other'];

const ITEM_FIELDS = ['kind', 'company_id', 'supplier_name', 'series', 'article', 'finish', 'size', 'thickness', 'article_code', 'price_source', 'price',
  'project_price', 'unit', 'currency', 'date', 'quantities', 'quantity_text', 'total_amount', 'offer_type', 'price_type', 'project_name',
  'project_number', 'project_phase', 'delivery_date', 'notes'] as const;

type Company = { id: string; name: string };

/** True when the note was read from that sheet of the file. */
const noteOfSheet = (n: ParsedNote, sheet: string) =>
  n.sheet ? n.sheet === sheet : (n.title === sheet.trim() || n.title.startsWith(`${sheet.trim()} –`));

/**
 * What a user may see: admins see everything; the other users see the clients
 * visible to them and, of those, only the rows and notes of their own suppliers.
 */
export interface Scope { all: boolean; clientIds: string[]; companyIds: string[] }

/** SQL conditions limiting a query to the scope; pushes the values in params. */
function scopeSql(scope: Scope | undefined, params: any[], clientCol: string, companyCol: string): string[] {
  if (!scope || scope.all) return [];
  params.push(scope.clientIds);
  const a = `${clientCol}::text = ANY($${params.length}::text[])`;
  params.push(scope.companyIds);
  const b = `${companyCol}::text = ANY($${params.length}::text[])`;
  return [a, b];
}

const num = (v: any) => (v === null || v === undefined ? null : Number(v));

/** "Aspen 60 X 120" → ["aspen", "60x120"] */
export function searchWords(q: string | undefined): string[] {
  if (!q) return [];
  return q.toLowerCase().replace(/\s*[x×*]\s*(?=\d)/g, 'x').split(/\s+/).map(w => w.trim()).filter(Boolean).slice(0, 8);
}

function buildSearchText(i: Partial<CustomerPriceItem>, companyName?: string | null): string {
  return [companyName, i.supplier_name, i.series, i.article, i.finish, i.size, i.thickness, i.article_code, i.project_name, i.offer_type, i.notes]
    .filter(Boolean).join(' ').toLowerCase();
}

/** One purchased article from the invoices, in the same shape as an Excel row. */
interface InvoicePurchase {
  key: string;
  article_key: string;       // article id, or code:<CODE>, or desc:<description>
  client_id: string;
  client_name: string;
  company_id: string;
  company_name: string;
  article_code: string | null;
  description: string;
  unit: string | null;
  price: number | null;      // last net price paid
  min_price: number | null;
  max_price: number | null;
  date: string | null;       // last invoice
  quantities: Record<string, number>;
  invoices: number;
  history: { date: string | null; price: number | null; quantity: number; invoice_number: string | null; invoice_id: string | null;
    project_id?: string | null; project_name?: string | null; project_code?: string | null; offer_id?: string | null }[];
  list_price: number | null; // current supplier list price of the article (Articoli › Listini)
  list_name: string | null;
  price_type: string | null; // retail / progetto / promozionale / da_verificare, chosen on the invoice line
  promo_name: string | null;
  // Retail only: the client's list price (confirmed) and a newer invoiced price still to confirm
  list?: ClientListPrice;
}

interface ClientListPrice {
  price: number;
  date: string | null;
  first_date: string | null; // first and last invoice at the list price
  last_date: string | null;
  last_invoice_id: string | null;
  last_invoice_number: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  pending: { price: number; date: string | null; invoice_id: string | null; invoice_number: string | null } | null;
}

export class CustomerPriceService {
  private items = () => AppDataSource.getRepository(CustomerPriceItem);
  private notes = () => AppDataSource.getRepository(CustomerPriceNote);
  private imports = () => AppDataSource.getRepository(CustomerPriceImport);

  private async companies(): Promise<Company[]> {
    return AppDataSource.query(`SELECT id::text AS id, name FROM companies ORDER BY name`);
  }

  // ---------------- invoices (from 2027) ----------------

  /** Invoice lines of any date grouped by client + supplier + article. */
  private async invoicePurchases(f: { client_id?: string; company_id?: string; words?: string[]; limit?: number; scope?: Scope }): Promise<InvoicePurchase[]> {
    const params: any[] = [];
    const where = [`inv.client_id IS NOT NULL`, `inv.status = 'processed'`, `li.is_down_payment = false`];
    where.push(...scopeSql(f.scope, params, 'inv.client_id', 'inv.company_id'));
    if (f.client_id) { params.push(f.client_id); where.push(`inv.client_id::text = $${params.length}`); }
    if (f.company_id) { params.push(f.company_id); where.push(`inv.company_id::text = $${params.length}`); }
    for (const w of f.words || []) {
      params.push(`%${w}%`);
      where.push(`LOWER(CONCAT_WS(' ', c.name, li.article_code, li.description, a.description, a.extra::text)) LIKE $${params.length}`);
    }
    params.push(f.limit || 3000);
    const rows: any[] = await AppDataSource.query(
      `SELECT inv.client_id::text AS client_id, cl.name AS client_name, inv.company_id::text AS company_id, c.name AS company_name,
              li.article_id::text AS article_id, li.article_code, COALESCE(NULLIF(a.description, ''), li.description) AS description,
              li.unit, li.quantity, li.unit_price, li.line_total, inv.invoice_date, inv.invoice_number, inv.id::text AS invoice_id,
              COALESCE(a.list_price, li.list_price) AS list_price, pl.name AS list_name,
              COALESCE(li.price_type, inv.price_type, 'da_verificare') AS price_type, li.promo_name,
              li.project_id::text AS project_id, li.offer_id::text AS offer_id, pr.project_name, pr.project_code, pr.project_number
         FROM invoice_line_items li
         JOIN invoices inv ON inv.id = li.invoice_id
         JOIN clients cl ON cl.id::text = inv.client_id::text
         JOIN companies c ON c.id::text = inv.company_id::text
         LEFT JOIN articles a ON a.id = li.article_id
         LEFT JOIN price_lists pl ON pl.id = a.price_list_id
         LEFT JOIN projects pr ON pr.id::text = li.project_id::text
        WHERE ${where.join(' AND ')}
        ORDER BY inv.invoice_date DESC, inv.invoice_number DESC, li.line_number DESC
        LIMIT $${params.length}`, params);

    const groups = new Map<string, InvoicePurchase>();
    for (const r of rows) {
      const art = r.article_id || (r.article_code ? `code:${String(r.article_code).toUpperCase()}` : `desc:${String(r.description).toLowerCase()}`);
      // A project or promo price is a different price from retail: keep each type on its own row
      const key = `${r.client_id}|${r.company_id}|${art}${r.price_type ? `|${r.price_type}` : ''}`;
      const qty = Number(r.quantity) || 0;
      const price = qty > 0 && Number(r.line_total) > 0 ? Number(r.line_total) / qty : num(r.unit_price);
      const date = r.invoice_date ? (r.invoice_date instanceof Date ? r.invoice_date.toISOString().slice(0, 10) : String(r.invoice_date).slice(0, 10)) : null;
      let g = groups.get(key);
      if (!g) {
        g = {
          key, article_key: art, client_id: r.client_id, client_name: r.client_name, company_id: r.company_id, company_name: r.company_name,
          article_code: r.article_code, description: r.description, unit: r.unit, price, min_price: price, max_price: price,
          date, quantities: {}, invoices: 0, history: [],
          list_price: r.list_price === null || r.list_price === undefined ? null : Number(r.list_price), list_name: r.list_name || null,
          price_type: r.price_type || null, promo_name: r.promo_name || null,
        };
        groups.set(key, g);
      }
      if (price !== null) {
        g.min_price = g.min_price === null ? price : Math.min(g.min_price, price);
        g.max_price = g.max_price === null ? price : Math.max(g.max_price, price);
      }
      if (date) g.quantities[date.slice(0, 4)] = (g.quantities[date.slice(0, 4)] || 0) + qty;
      g.invoices++;
      if (g.history.length < 200) g.history.push({ date, price, quantity: qty, invoice_number: r.invoice_number, invoice_id: r.invoice_id,
        project_id: r.project_id || null, project_name: r.project_name || null,
        project_code: r.project_code || (r.project_number ? `#${r.project_number}` : null), offer_id: r.offer_id || null });
    }
    return [...groups.values()];
  }

  // ---------------- overview & search ----------------

  /** Clients that have a card, with what it holds. */
  async overview(scope?: Scope) {
    const params: any[] = [];
    const itScope = scopeSql(scope, params, 'i.client_id', 'i.company_id');
    const ntScope = scopeSql(scope, params, 'n.client_id', 'n.company_id');
    const invScope = scopeSql(scope, params, 'inv.client_id', 'inv.company_id');
    const and = (c: string[]) => (c.length ? ` AND ${c.join(' AND ')}` : '');
    const rows: any[] = await AppDataSource.query(
      `WITH it AS (
         SELECT i.client_id::text AS client_id, COUNT(*) FILTER (WHERE kind = 'purchase')::int AS purchases,
                COUNT(*) FILTER (WHERE kind = 'net_price')::int AS net_prices,
                COUNT(*) FILTER (WHERE kind = 'offer')::int AS offers,
                COUNT(*) FILTER (WHERE kind = 'cited')::int AS cited,
                MAX(i.date) AS last_date, MAX(i.updated_at) AS updated_at,
                ARRAY_REMOVE(ARRAY_AGG(DISTINCT COALESCE(c.name, i.supplier_name)), NULL) AS suppliers
           FROM customer_price_items i LEFT JOIN companies c ON c.id = i.company_id
          WHERE TRUE${and(itScope)}
          GROUP BY i.client_id),
       nt AS (SELECT n.client_id::text AS client_id, COUNT(*)::int AS notes, MAX(n.updated_at) AS updated_at FROM customer_price_notes n
               WHERE TRUE${and(ntScope)} GROUP BY n.client_id),
       inv AS (SELECT inv.client_id::text AS client_id, COUNT(DISTINCT inv.id)::int AS invoices, MAX(inv.invoice_date) AS last_date,
                      ARRAY_AGG(DISTINCT c.name) AS suppliers
                 FROM invoices inv JOIN companies c ON c.id::text = inv.company_id::text
                WHERE inv.client_id IS NOT NULL AND inv.status = 'processed'${and(invScope)}
                GROUP BY inv.client_id)
       SELECT cl.id::text AS id, cl.name, cl.country, cl.city,
              COALESCE(it.purchases, 0) AS purchases, COALESCE(it.net_prices, 0) AS net_prices, COALESCE(it.offers, 0) AS offers,
              COALESCE(it.cited, 0) AS cited, COALESCE(nt.notes, 0) AS notes, COALESCE(inv.invoices, 0) AS invoices,
              GREATEST(it.last_date, inv.last_date) AS last_date,
              GREATEST(it.updated_at, nt.updated_at) AS updated_at,
              (SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(it.suppliers, '{}') || COALESCE(inv.suppliers, '{}')) ORDER BY 1)) AS suppliers
         FROM clients cl
         LEFT JOIN it ON it.client_id = cl.id::text
         LEFT JOIN nt ON nt.client_id = cl.id::text
         LEFT JOIN inv ON inv.client_id = cl.id::text
        WHERE it.client_id IS NOT NULL OR nt.client_id IS NOT NULL OR inv.client_id IS NOT NULL
        ORDER BY cl.name`, params);
    return { clients: rows, invoice_start: INVOICE_START };
  }

  /**
   * Who pays what: every row matching all the words (series, article, size, supplier ...),
   * from the Excel history and from the invoices, with min / average / max price.
   */
  async search(f: { q?: string; company_id?: string; client_id?: string; kind?: string; limit?: number }, scope?: Scope) {
    const words = searchWords(f.q);
    const params: any[] = [];
    const where: string[] = scopeSql(scope, params, 'i.client_id', 'i.company_id');
    for (const w of words) { params.push(`%${w}%`); where.push(`i.search_text LIKE $${params.length}`); }
    if (f.company_id) { params.push(f.company_id); where.push(`i.company_id::text = $${params.length}`); }
    if (f.client_id) { params.push(f.client_id); where.push(`i.client_id::text = $${params.length}`); }
    if (f.kind && KINDS.includes(f.kind)) { params.push(f.kind); where.push(`i.kind = $${params.length}`); }
    const limit = Math.min(Number(f.limit) || 500, 2000);
    params.push(limit);
    const rows: any[] = await AppDataSource.query(
      `SELECT i.*, i.id::text AS id, cl.name AS client_name, cl.country AS client_country, c.name AS company_name
         FROM customer_price_items i
         JOIN clients cl ON cl.id::text = i.client_id::text
         LEFT JOIN companies c ON c.id = i.company_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY i.series NULLS LAST, i.article NULLS LAST, i.size NULLS LAST, i.price NULLS LAST
        LIMIT $${params.length}`, params);

    const invoice = (!f.kind || f.kind === 'purchase' || f.kind === 'invoice')
      ? await this.invoicePurchases({ client_id: f.client_id, company_id: f.company_id, words, limit: 3000, scope })
      : [];

    const excelRows = f.kind === 'invoice' ? [] : rows.map(r => this.itemOut(r));
    const all = [
      ...excelRows.map(r => ({ ...r, source_type: r.kind })),
      ...invoice.map(g => ({
        id: `inv:${g.key}`, kind: 'invoice', source_type: 'invoice', client_id: g.client_id, client_name: g.client_name,
        company_id: g.company_id, company_name: g.company_name, supplier_name: g.company_name, series: null,
        article: g.description, article_code: g.article_code, finish: null, size: null, thickness: null,
        price: g.price, min_price: g.min_price, max_price: g.max_price, unit: g.unit, date: g.date, quantities: g.quantities,
        price_type: g.price_type, promo_name: g.promo_name,
      })),
    ];

    const prices = all.filter(r => r.price !== null && r.price > 0 && r.kind !== 'offer' && r.kind !== 'cited').map(r => Number(r.price));
    const clients = new Set(all.map(r => r.client_id));
    const stats = {
      rows: all.length,
      clients: clients.size,
      min: prices.length ? Math.min(...prices) : null,
      max: prices.length ? Math.max(...prices) : null,
      avg: prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null,
      truncated: rows.length >= limit,
    };
    return { rows: all, stats, words };
  }

  // ---------------- client card ----------------

  private itemOut(r: any) {
    return {
      ...r,
      price: num(r.price), project_price: num(r.project_price), total_amount: num(r.total_amount),
      date: r.date ? String(r.date instanceof Date ? r.date.toISOString() : r.date).slice(0, 10) : null,
      delivery_date: r.delivery_date ? String(r.delivery_date instanceof Date ? r.delivery_date.toISOString() : r.delivery_date).slice(0, 10) : null,
      price_type: r.price_type || priceTypeFromText(r.offer_type) || 'da_verificare',
      search_text: undefined,
    };
  }

  async clientCard(clientId: string, scope?: Scope) {
    if (scope && !scope.all && !scope.clientIds.includes(clientId)) return null;
    const [client] = await AppDataSource.query(`SELECT id::text AS id, name, country, city FROM clients WHERE id::text = $1`, [clientId]);
    if (!client) return null;
    const ip: any[] = [clientId];
    const iw = scopeSql(scope, ip, 'i.client_id', 'i.company_id');
    const np: any[] = [clientId];
    const nw = scopeSql(scope, np, 'n.client_id', 'n.company_id');
    const and = (c: string[]) => (c.length ? ` AND ${c.join(' AND ')}` : '');
    const [items, notes, imports, invoice] = await Promise.all([
      AppDataSource.query(
        `SELECT i.*, i.id::text AS id, c.name AS company_name FROM customer_price_items i
           LEFT JOIN companies c ON c.id = i.company_id
          WHERE i.client_id::text = $1${and(iw)}
          ORDER BY COALESCE(c.name, i.supplier_name) NULLS LAST, i.series NULLS LAST, i.article NULLS LAST, i.finish NULLS LAST, i.size NULLS LAST`, ip),
      AppDataSource.query(
        `SELECT n.*, n.id::text AS id, c.name AS company_name FROM customer_price_notes n
           LEFT JOIN companies c ON c.id = n.company_id
          WHERE n.client_id::text = $1${and(nw)} ORDER BY n.note_date DESC NULLS LAST, n.kind, n.title`, np),
      scope && !scope.all ? Promise.resolve([]) : this.imports().find({ where: { client_id: clientId }, order: { created_at: 'DESC' } }),
      this.invoicePurchases({ client_id: clientId, scope }),
    ]);
    await this.attachListPrices(clientId, invoice);
    return {
      client,
      items: items.map((r: any) => this.itemOut(r)),
      notes: notes.map((n: any) => ({ ...n, note_date: n.note_date ? String(n.note_date instanceof Date ? n.note_date.toISOString() : n.note_date).slice(0, 10) : null })),
      imports,
      invoice_purchases: invoice.sort((a, b) => (a.company_name || '').localeCompare(b.company_name || '') || (a.description || '').localeCompare(b.description || '')),
      invoice_start: INVOICE_START,
    };
  }

  // ---------------- client retail price list ----------------

  /**
   * Retail articles: the list price stays as confirmed. The first time an article is seen,
   * its last invoiced retail price becomes the list price; afterwards a newer invoice with
   * another price is shown as "to confirm" until it is confirmed or ignored.
   */
  private async attachListPrices(clientId: string, groups: InvoicePurchase[]) {
    const retail = groups.filter(g => g.price_type === 'retail' && g.history.some(h => h.price != null));
    if (!retail.length) return;
    const rows: any[] = await AppDataSource.query(
      `SELECT company_id, article_key, price, date, invoice_id, invoice_number, checked_until
         FROM customer_list_prices WHERE client_id = $1`, [clientId]);
    const day = (d: any) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);
    const saved = new Map(rows.map(r => [`${r.company_id}|${r.article_key}`, r]));
    for (const g of retail) {
      const priced = g.history.filter(h => h.price != null); // newest first
      let row = saved.get(`${g.company_id}|${g.article_key}`);
      if (!row) {
        const last = priced[0];
        row = { price: last.price, date: last.date, invoice_id: last.invoice_id, invoice_number: last.invoice_number, checked_until: null };
        await AppDataSource.query(
          `INSERT INTO customer_list_prices (client_id, company_id, article_key, price, date, invoice_id, invoice_number)
           VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (client_id, company_id, article_key) DO NOTHING`,
          [clientId, g.company_id, g.article_key, last.price, last.date, last.invoice_id, last.invoice_number]);
      }
      const price = Number(row.price);
      const seenUntil = [day(row.date), day(row.checked_until)].filter(Boolean).sort().pop() || '';
      const newer = priced.find(h => (h.date || '') > seenUntil && Math.abs(Number(h.price) - price) > 0.005);
      const same = priced.filter(h => Math.abs(Number(h.price) - price) <= 0.005); // newest first
      const lastSame = same[0], firstSame = same[same.length - 1];
      g.list = {
        price, date: day(row.date),
        first_date: firstSame?.date || day(row.date), last_date: lastSame?.date || day(row.date),
        last_invoice_id: lastSame?.invoice_id || row.invoice_id || null, last_invoice_number: lastSame?.invoice_number || row.invoice_number || null, invoice_id: row.invoice_id || null, invoice_number: row.invoice_number || null,
        pending: newer ? { price: Number(newer.price), date: newer.date, invoice_id: newer.invoice_id, invoice_number: newer.invoice_number } : null,
      };
    }
  }

  /** Confirms an invoiced retail price as the client's list price for that article. */
  async confirmListPrice(clientId: string, b: any, userId: string) {
    if (!b?.company_id || !b?.article_key || b.price == null) throw new Error('Dati mancanti');
    const price = toNumber(b.price);
    if (price == null) throw new Error('Prezzo non valido');
    await AppDataSource.query(
      `INSERT INTO customer_list_prices (client_id, company_id, article_key, price, date, invoice_id, invoice_number, checked_until, updated_by_user_id, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8, now())
       ON CONFLICT (client_id, company_id, article_key) DO UPDATE SET price = EXCLUDED.price, date = EXCLUDED.date,
         invoice_id = EXCLUDED.invoice_id, invoice_number = EXCLUDED.invoice_number, checked_until = NULL,
         updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = now()`,
      [clientId, String(b.company_id), String(b.article_key), price, toIsoDate(b.date) || null, b.invoice_id || null, b.invoice_number || null, userId]);
  }

  /** Keeps the list price: the different prices invoiced up to that day are not asked again. */
  async ignoreListPrice(clientId: string, b: any, userId: string) {
    if (!b?.company_id || !b?.article_key) throw new Error('Dati mancanti');
    await AppDataSource.query(
      `UPDATE customer_list_prices SET checked_until = $4, updated_by_user_id = $5, updated_at = now()
        WHERE client_id = $1 AND company_id = $2 AND article_key = $3`,
      [clientId, String(b.company_id), String(b.article_key), toIsoDate(b.until) || new Date().toISOString().slice(0, 10), userId]);
  }

  // ---------------- Excel import ----------------

  private async resolveSuppliers(items: ParsedItem[], extra: (string | null)[]) {
    const companies = await this.companies();
    const names = [...new Set([...items.map(i => i.supplier_name), ...extra].filter(Boolean) as string[])];
    const map = new Map<string, Company | null>();
    for (const n of names) map.set(n, matchCompany(n, companies));
    return map;
  }

  /** Reads the file and tells what would be imported; saves nothing. */
  async preview(buffer: Buffer, clientId: string) {
    const parsed = parseCustomerWorkbook(buffer);
    const suppliers = await this.resolveSuppliers(parsed.items, parsed.notes.map(n => n.supplier_name));
    const [existing] = await AppDataSource.query(
      `SELECT (SELECT COUNT(*) FROM customer_price_items WHERE client_id::text = $1 AND source = 'excel')::int AS items,
              (SELECT COUNT(*) FROM customer_price_notes WHERE client_id::text = $1 AND source = 'excel')::int AS notes`, [clientId]);
    return {
      format: parsed.format,
      sheets: parsed.sheets.map(s => ({
        ...s,
        notes: s.notes ?? parsed.notes.filter(n => noteOfSheet(n, s.name)).length,
      })),
      // names written in the rows, plus sheet names of notes that look like a supplier
      suppliers: [...suppliers.entries()]
        .filter(([name, c]) => c || parsed.items.some(i => i.supplier_name === name))
        .map(([name, c]) => ({ name, company_id: c?.id || null, company_name: c?.name || null })),
      sample: parsed.items.slice(0, 12),
      totals: {
        purchase: parsed.items.filter(i => i.kind === 'purchase').length,
        net_price: parsed.items.filter(i => i.kind === 'net_price').length,
        offer: parsed.items.filter(i => i.kind === 'offer').length,
        cited: parsed.items.filter(i => i.kind === 'cited').length,
        notes: parsed.notes.length,
      },
      existing,
    };
  }

  /**
   * Imports the chosen sheets of the file. With replace (default) the rows and notes of
   * earlier Excel imports of the client are removed first; rows written by hand are kept.
   */
  async import(buffer: Buffer, opts: {
    clientId: string; filename: string; user: { id: string; name: string };
    sheets?: string[]; replace?: boolean; supplierMap?: Record<string, string | null>;
  }) {
    const parsed = parseCustomerWorkbook(buffer);
    const chosen = opts.sheets && opts.sheets.length ? new Set(opts.sheets) : null;
    const inSheet = (sheet: string) => !chosen || chosen.has(sheet);
    const items = parsed.items.filter(i => inSheet(i.sheet_name));
    const notes = parsed.notes.filter(n => !chosen || [...chosen].some(s => noteOfSheet(n, s)));

    const suppliers = await this.resolveSuppliers(items, notes.map(n => n.supplier_name));
    const companies = await this.companies();
    const byId = new Map(companies.map(c => [c.id, c]));
    // choices made in the preview win over the automatic match
    for (const [name, id] of Object.entries(opts.supplierMap || {})) {
      suppliers.set(name, id ? byId.get(id) || null : null);
    }

    return AppDataSource.transaction(async (m) => {
      if (opts.replace !== false) {
        await m.query(`DELETE FROM customer_price_items WHERE client_id::text = $1 AND source = 'excel'`, [opts.clientId]);
        await m.query(`DELETE FROM customer_price_notes WHERE client_id::text = $1 AND source = 'excel'`, [opts.clientId]);
        // the files replaced no longer hold any row: drop them from "File caricati"
        await m.query(`DELETE FROM customer_price_imports WHERE client_id::text = $1`, [opts.clientId]);
      }
      const summary = {
        purchase: items.filter(i => i.kind === 'purchase').length,
        net_price: items.filter(i => i.kind === 'net_price').length,
        offer: items.filter(i => i.kind === 'offer').length,
        cited: items.filter(i => i.kind === 'cited').length,
        notes: notes.length,
        format: parsed.format,
        sheets: [...new Set(items.map(i => i.sheet_name).concat(notes.map(n => n.sheet || n.title)))],
        unmatched_suppliers: [...suppliers.entries()].filter(([n, c]) => !c && items.some(i => i.supplier_name === n)).map(([n]) => n),
      };
      const imp = await m.getRepository(CustomerPriceImport).save(m.getRepository(CustomerPriceImport).create({
        client_id: opts.clientId, filename: opts.filename, uploaded_by_user_id: opts.user.id, uploaded_by_name: opts.user.name, summary,
      }));

      const itemRepo = m.getRepository(CustomerPriceItem);
      const rows = items.map(i => {
        const company = i.supplier_name ? suppliers.get(i.supplier_name) || null : null;
        const row = itemRepo.create({
          ...i,
          client_id: opts.clientId,
          company_id: company?.id || null,
          supplier_name: company ? company.name : i.supplier_name,
          source: 'excel',
          import_id: imp.id,
          currency: 'EUR',
        });
        row.search_text = buildSearchText(row, company?.name);
        return row;
      });
      for (let k = 0; k < rows.length; k += 500) await itemRepo.save(rows.slice(k, k + 500));

      const noteRepo = m.getRepository(CustomerPriceNote);
      await noteRepo.save(notes.map(n => {
        const company = n.supplier_name ? suppliers.get(n.supplier_name) || null : null;
        return noteRepo.create({
          client_id: opts.clientId, kind: n.kind, title: n.title.slice(0, 250), content: n.content, note_date: n.note_date || null,
          company_id: company?.id || null, supplier_name: company?.name || n.supplier_name || null, source: 'excel', import_id: imp.id,
        });
      }));
      return { import: imp, summary };
    });
  }

  async deleteImport(id: string) {
    await AppDataSource.transaction(async (m) => {
      await m.query(`DELETE FROM customer_price_items WHERE import_id = $1`, [id]);
      await m.query(`DELETE FROM customer_price_notes WHERE import_id = $1`, [id]);
      await m.query(`DELETE FROM customer_price_imports WHERE id = $1`, [id]);
    });
  }

  // ---------------- rows and notes written by hand ----------------

  private async cleanItem(body: any, current?: CustomerPriceItem) {
    const out: any = {};
    for (const k of ITEM_FIELDS) if (k in body) out[k] = body[k] === '' ? null : body[k];
    if ('kind' in out && !KINDS.includes(out.kind)) throw new Error('Tipo di riga non valido');
    if (out.price_type && !isPriceType(out.price_type)) throw new Error('Tipo di prezzo non valido');
    for (const k of ['series', 'article', 'finish']) if (out[k]) out[k] = String(out[k]).trim().toUpperCase();
    if ('size' in out) out.size = normalizeSize(out.size);
    if ('thickness' in out) out.thickness = normalizeThickness(out.thickness);
    for (const k of ['price', 'project_price', 'total_amount']) if (k in out) out[k] = toNumber(out[k]);
    for (const k of ['date', 'delivery_date']) if (k in out) out[k] = toIsoDate(out[k]);
    if ('quantities' in out) {
      const q: Record<string, number> = {};
      for (const [y, v] of Object.entries(out.quantities || {})) {
        const n = toNumber(v);
        if (/^\d{4}$/.test(y) && n) q[y] = n;
      }
      out.quantities = Object.keys(q).length ? q : null;
    }
    let companyName: string | null = null;
    if ('company_id' in out) {
      if (out.company_id) {
        const [c] = await AppDataSource.query(`SELECT name FROM companies WHERE id::text = $1`, [out.company_id]);
        if (!c) throw new Error('Fornitore non trovato');
        companyName = c.name;
        out.supplier_name = c.name;
      }
    } else if (current?.company_id) {
      const [c] = await AppDataSource.query(`SELECT name FROM companies WHERE id::text = $1`, [current.company_id]);
      companyName = c?.name || null;
    }
    const merged = { ...(current || {}), ...out };
    out.search_text = buildSearchText(merged, companyName);
    return out;
  }

  async createItem(clientId: string, body: any) {
    const data = await this.cleanItem(body);
    const repo = this.items();
    const saved = await repo.save(repo.create({ kind: 'purchase', unit: 'm2', ...data, client_id: clientId, source: 'manual' }));
    return saved;
  }

  async updateItem(id: string, body: any) {
    const repo = this.items();
    const current = await repo.findOne({ where: { id } });
    if (!current) throw new Error('Riga non trovata');
    const data = await this.cleanItem(body, current);
    await repo.update(id, data);
    return repo.findOne({ where: { id } });
  }

  async deleteItem(id: string) {
    await this.items().delete(id);
  }

  async createNote(clientId: string, body: any) {
    const repo = this.notes();
    if (!body?.title || !body?.content) throw new Error('Titolo e testo sono obbligatori');
    return repo.save(repo.create({
      client_id: clientId,
      kind: NOTE_KINDS.includes(body.kind) ? body.kind : 'other',
      title: String(body.title).trim(),
      content: String(body.content),
      company_id: body.company_id || null,
      note_date: toIsoDate(body.note_date),
      source: 'manual',
    }));
  }

  async updateNote(id: string, body: any) {
    const repo = this.notes();
    const data: any = {};
    if (body.title !== undefined) data.title = String(body.title).trim();
    if (body.content !== undefined) data.content = String(body.content);
    if (body.kind !== undefined && NOTE_KINDS.includes(body.kind)) data.kind = body.kind;
    if (body.company_id !== undefined) data.company_id = body.company_id || null;
    if (body.note_date !== undefined) data.note_date = toIsoDate(body.note_date);
    await repo.update(id, data);
    return repo.findOne({ where: { id } });
  }

  async deleteNote(id: string) {
    await this.notes().delete(id);
  }
}
