import { isPriceType } from '../utils/priceTypes';
import { AppDataSource } from '../config/database';
import { Invoice, InvoiceStatus } from '../entities/Invoice';
import { InvoiceLineItem } from '../entities/InvoiceLineItem';
import { Client } from '../entities/Client';
import { S3Service } from './S3Service';
import { ProjectService } from './ProjectService';
import { ArticleService } from './ArticleService';
import { v4 as uuidv4 } from 'uuid';
import { createHash } from 'crypto';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import Anthropic from '@anthropic-ai/sdk';
import { pdfText } from './PriceListParser';

const getAnthropicClient = () => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.warn('⚠️  ANTHROPIC_API_KEY not found - invoice AI extraction disabled');
    return null;
  }
  return new Anthropic({ apiKey });
};

const getS3Client = () => new S3Client({
  region: process.env.AWS_REGION || 'eu-north-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});

/** Raised when the same invoice is already in the app; carries the existing one. */
export class DuplicateInvoiceError extends Error {
  constructor(message: string, public existing: { id: string; invoice_number: string | null; invoice_date: any }) {
    super(message);
  }
}

const fmtDay = (d: any) => {
  if (!d) return '';
  const m = String(d instanceof Date ? d.toISOString() : d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/** Lines for a down payment / advance already paid by the client (same words as DOWN_PAYMENT_SQL). */
const DOWN_PAYMENT_RE = /\b(down\s*-?\s*payments?|acconto|acconti|anticipo|advance\s+payment|pre-?payment)\b/i;
export const DOWN_PAYMENT_SQL = `'\\m(down\\s*-?\\s*payments?|acconto|acconti|anticipo|advance\\s+payment|pre-?payment)\\M'`;
export function isDownPaymentText(...texts: (string | null | undefined)[]): boolean {
  return texts.some(t => !!t && DOWN_PAYMENT_RE.test(String(t)));
}
/** Invoice total: the goods, without the down payments already paid by the client. */
function goodsTotal(items: { line_total: any; is_down_payment?: boolean }[]): number {
  return items.filter(i => !i.is_down_payment).reduce((sum, i) => sum + Number(i.line_total || 0), 0);
}

/** Only editable line fields; empty references become null, unknown price types are refused. */
function cleanLine(data: any): Partial<InvoiceLineItem> {
  const { id, invoice_id, article, invoice, created_at, line_number, ...rest } = data || {};
  for (const k of ['project_id', 'offer_id', 'price_type', 'promo_name']) {
    if (rest[k] === '') rest[k] = null;
  }
  if (rest.is_down_payment !== undefined) rest.is_down_payment = !!rest.is_down_payment;
  if (rest.price_type && !isPriceType(rest.price_type)) throw new Error('Tipo di prezzo non valido');
  if (rest.price_type && rest.price_type !== 'progetto' && rest.project_id === undefined) rest.project_id = null;
  if (rest.price_type && rest.price_type !== 'promozionale' && rest.promo_name === undefined) rest.promo_name = null;
  return rest;
}

export class InvoiceService {
  private invoiceRepo = AppDataSource.getRepository(Invoice);
  private lineItemRepo = AppDataSource.getRepository(InvoiceLineItem);
  private clientRepo = AppDataSource.getRepository(Client);
  private s3Service = new S3Service();

  async uploadAndProcess(
    file: Express.Multer.File,
    companyId: string,
    clientId: string | null,
    userId: string,
    priceType?: string | null,
  ): Promise<Invoice> {
    // The same PDF for the same supplier is refused before anything is stored
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');
    const sameFile = await this.invoiceRepo.findOne({ where: { company_id: companyId, file_hash: fileHash } });
    if (sameFile) {
      throw new DuplicateInvoiceError(
        `Questo file è già stato caricato${sameFile.invoice_number ? ` (fattura N. ${sameFile.invoice_number}${sameFile.invoice_date ? ` del ${fmtDay(sameFile.invoice_date)}` : ''})` : ''}`,
        { id: sameFile.id, invoice_number: sameFile.invoice_number, invoice_date: sameFile.invoice_date },
      );
    }

    // Upload to S3
    const s3Key = `invoices/${uuidv4()}.pdf`;
    const s3Client = getS3Client();
    await s3Client.send(new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket',
      Key: s3Key,
      Body: file.buffer,
      ContentType: 'application/pdf',
    }));

    // Create invoice record
    const invoice = this.invoiceRepo.create({
      company_id: companyId,
      client_id: clientId || undefined,
      status: InvoiceStatus.PROCESSING,
      s3_key: s3Key,
      original_filename: file.originalname,
      file_size: file.size,
      file_hash: fileHash,
      uploaded_by_user_id: userId,
      price_type: isPriceType(priceType) ? priceType : 'retail',
    });
    await this.invoiceRepo.save(invoice);

    // Fire-and-forget AI extraction
    this.processInvoice(invoice.id).catch(err => {
      console.error(`[INVOICE] Processing failed for ${invoice.id}:`, err.message);
    });

    return invoice;
  }

  async processInvoice(invoiceId: string): Promise<void> {
    const invoice = await this.invoiceRepo.findOneBy({ id: invoiceId });
    if (!invoice) throw new Error('Invoice not found');

    try {
      // Download PDF from S3
      const s3Client = getS3Client();
      const response = await s3Client.send(new GetObjectCommand({
        Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket',
        Key: invoice.s3_key,
      }));

      const bodyBytes = await response.Body?.transformToByteArray();
      if (!bodyBytes) throw new Error('Empty PDF file');
      const pdfBuffer = Buffer.from(bodyBytes);

      // Extract text from PDF (retries the flaky pdf-parse reads)
      const { text: extractedText } = await pdfText(pdfBuffer);

      if (!extractedText || extractedText.trim().length < 10) {
        throw new Error('Could not extract text from PDF - file may be scanned/image-based');
      }

      // Save raw text
      invoice.raw_extracted_text = extractedText;
      await this.invoiceRepo.save(invoice);

      // AI extraction
      const client = getAnthropicClient();
      if (!client) {
        throw new Error('Anthropic API key not configured');
      }

      const aiResponse = await client.messages.create({
        model: 'claude-opus-5',
        max_tokens: 16000,
        messages: [{
          role: 'user',
          content: `You are an invoice data extraction system for an Italian sales agency. Extract structured data from this invoice text.

INVOICE TEXT:
"""
${extractedText.substring(0, 15000)}
"""

Extract and return ONLY valid JSON with this structure:
{
  "invoice_number": "string or null",
  "invoice_date": "YYYY-MM-DD or null",
  "total_amount": number or null,
  "currency": "EUR",
  "line_items": [
    {
      "line_number": 1,
      "article_code": "string or null",
      "description": "string",
      "quantity": number,
      "unit": "m2" or "pz" or "ml" or "kg" or "lt" or "other",
      "unit_price": number,
      "discount_percent": number or null,
      "line_total": number,
      "is_down_payment": boolean,
      "raw_text": "original line text from PDF"
    }
  ]
}

RULES:
- Italian invoices: look for "Fattura", "Nr.", "N.", "Data", "Importo", "Totale"
- Article codes may be alphanumeric like "ABK-123", "FLV.456", "60x120" etc.
- Units: "mq" or "m2" or "m²" = square meters (use "m2"), "pz" = pieces, "ml" = linear meters, "kg" = kilograms
- Prices may use comma as decimal separator (15,50 = 15.50) — convert to dot decimal
- Discount may appear as percentage or compound discount (50+10)
- For compound discounts like "50+10", calculate the effective single percentage
- If you cannot determine a field, use null
- All monetary amounts must be numbers (not strings)
- A line for a down payment / advance already paid by the customer ("DOWNPAYMENT", "down payment", "acconto", "anticipo") is a line item with "is_down_payment": true and its amount as printed (usually negative); every other line has "is_down_payment": false

CRITICAL — how to identify quantity and unit_price:
- READ THE COLUMN HEADERS in the PDF carefully. The column labeled "Quantity" or "Quantità" or "Qta" contains the quantity. The column labeled "Price" or "Prezzo" contains the unit price.
- DO NOT assume which number is larger or smaller. The quantity in m2 can be LARGER than the price per m2.
- Example from a real invoice: Code 0013288, Quantity = 87.84 M2, Price = 24.50 EUR/m2, Amount = 2152.08 EUR. Here 87.84 is the quantity (m2) and 24.50 is the price.
- ALWAYS verify: quantity × unit_price should approximately equal line_total (the Amount column)
- If your extracted quantity × unit_price does NOT match the line_total, you probably swapped them — fix it
- The quantity often has the unit written next to it (e.g. "87,84 M2" or "3,36 M2")

- Return ONLY the JSON, no explanation or markdown`
        }]
      });

      // Parse AI response
      const textBlock = aiResponse.content.find((b) => b.type === 'text');
      const responseText = textBlock?.type === 'text' ? textBlock.text : '';
      let parsed: any;
      try {
        // Try to extract JSON from response (may have markdown wrappers)
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error('No JSON found in AI response');
        parsed = JSON.parse(jsonMatch[0]);
      } catch (parseErr) {
        throw new Error(`Failed to parse AI response: ${(parseErr as Error).message}`);
      }

      // Update invoice header
      if (parsed.invoice_number) invoice.invoice_number = parsed.invoice_number;
      if (parsed.invoice_date) invoice.invoice_date = parsed.invoice_date;
      if (parsed.total_amount) invoice.total_amount = parsed.total_amount;
      if (parsed.currency) invoice.currency = parsed.currency;

      // Same number already registered for this supplier in the same year: stop here,
      // so the purchases and the commissions are not counted twice
      const twin = await this.findSameNumber(invoice.company_id, invoice.invoice_number, invoice.invoice_date, invoice.id);
      if (twin) {
        await this.invoiceRepo.save(invoice);
        throw new Error(`Fattura già presente: N. ${twin.invoice_number}${twin.invoice_date ? ` del ${fmtDay(twin.invoice_date)}` : ''}. Elimina questa copia.`);
      }

      // Save line items
      if (parsed.line_items && Array.isArray(parsed.line_items)) {
        const lineItems = parsed.line_items.map((item: any, idx: number) => {
          return this.lineItemRepo.create({
            invoice_id: invoice.id,
            line_number: item.line_number || idx + 1,
            article_code: item.article_code || null,
            description: item.description || 'Unknown',
            quantity: Number(item.quantity) || 0,
            unit: item.unit || 'pz',
            unit_price: Number(item.unit_price) || 0,
            discount_percent: item.discount_percent ? Number(item.discount_percent) : null,
            line_total: Number(item.line_total) || 0,
            raw_text: item.raw_text || null,
            is_down_payment: item.is_down_payment === true || isDownPaymentText(item.description, item.article_code, item.raw_text),
          });
        });
        await this.lineItemRepo.save(lineItems);

        // Link each line to the supplier's price-list article by its code
        try {
          const m = await new ArticleService().matchLineItems({ invoiceIds: [invoice.id] });
          console.log(`[INVOICE] Articles for ${invoice.id}: ${m.matched} matched, ${m.unmatched} not in price lists, ${m.no_code} without code`);
        } catch (matchErr) {
          console.warn(`[INVOICE] ⚠️ Article match failed for ${invoice.id}:`, (matchErr as Error).message);
        }

        // Recalculate total if not provided. With a down payment line the printed total is
        // what is still to be paid: the invoice is worth the goods, down payment excluded
        if (!parsed.total_amount || lineItems.some((i: any) => i.is_down_payment)) {
          invoice.total_amount = goodsTotal(lineItems);
        }
      }

      invoice.status = InvoiceStatus.PROCESSED;
      invoice.error_message = null as any;
      await this.invoiceRepo.save(invoice);
      console.log(`[INVOICE] ✅ Processed ${invoice.id}: ${parsed.line_items?.length || 0} line items`);

      // Find the customer among existing clients (never overrides a client chosen at upload)
      if (!invoice.client_id) {
        try {
          await this.matchClient(invoice.id);
        } catch (matchErr) {
          console.warn(`[INVOICE] ⚠️ Client match failed for ${invoice.id}:`, (matchErr as Error).message);
        }
      }

      // Lines of an article offered to this client at a project/promo price: link them to that offer
      await this.linkProjectOffers([invoice.id]).catch(e => console.warn(`[INVOICE] ⚠️ Offer link failed for ${invoice.id}:`, (e as Error).message));

      // Auto-calculate commission
      try {
        const { CommissionService } = require('./CommissionService');
        const commService = new CommissionService();
        await commService.calculateInvoiceCommission(invoice.id);
        console.log(`[INVOICE] ✅ Commission calculated for ${invoice.id}`);
      } catch (commErr) {
        console.warn(`[INVOICE] ⚠️ Commission calc failed for ${invoice.id}:`, (commErr as Error).message);
      }

    } catch (err) {
      invoice.status = InvoiceStatus.ERROR;
      invoice.error_message = (err as Error).message;
      await this.invoiceRepo.save(invoice);
      console.error(`[INVOICE] ❌ Error processing ${invoice.id}:`, (err as Error).message);
    }
  }

  async getInvoices(filters: {
    company_id?: string;
    company_ids?: string[];
    client_id?: string;
    status?: string;
    start_date?: string;
    end_date?: string;
    to_verify?: boolean;
    page?: number;
    limit?: number;
  } = {}): Promise<{ invoices: Invoice[]; total: number }> {
    const qb = this.invoiceRepo.createQueryBuilder('inv')
      .leftJoinAndSelect('inv.company', 'company')
      .leftJoinAndSelect('inv.client', 'client')
      .leftJoinAndSelect('inv.uploaded_by_user', 'user');

    if (filters.company_id) qb.andWhere('inv.company_id = :companyId', { companyId: filters.company_id });
    if (filters.company_ids?.length) qb.andWhere('inv.company_id IN (:...companyIds)', { companyIds: filters.company_ids });
    if (filters.client_id) qb.andWhere('inv.client_id = :clientId', { clientId: filters.client_id });
    if (filters.status) qb.andWhere('inv.status = :status', { status: filters.status });
    if (filters.start_date) qb.andWhere('inv.invoice_date >= :startDate', { startDate: filters.start_date });
    if (filters.end_date) qb.andWhere('inv.invoice_date <= :endDate', { endDate: filters.end_date });
    // Invoices with at least one line whose kind of price is still to be checked
    if (filters.to_verify) {
      qb.andWhere(`EXISTS (SELECT 1 FROM invoice_line_items tv WHERE tv.invoice_id = inv.id AND tv.is_down_payment = false
        AND COALESCE(tv.price_type, inv.price_type, 'da_verificare') = 'da_verificare')`);
    }

    qb.orderBy('inv.created_at', 'DESC');

    const page = filters.page || 1;
    const limit = filters.limit || 50;
    qb.skip((page - 1) * limit).take(limit);

    const [invoices, total] = await qb.getManyAndCount();
    return { invoices, total };
  }

  async getInvoiceById(id: string): Promise<Invoice | null> {
    return this.invoiceRepo.findOne({
      where: { id },
      relations: ['company', 'client', 'uploaded_by_user', 'items', 'items.article'],
      order: { items: { line_number: 'ASC' } } as any,
    });
  }

  async deleteInvoice(id: string): Promise<void> {
    const invoice = await this.invoiceRepo.findOneBy({ id });
    if (!invoice) throw new Error('Invoice not found');

    // Delete from S3
    try { if (invoice.s3_key) await this.s3Service.deleteFile(invoice.s3_key); } catch (e) { /* ignore S3 errors */ }

    const projects: any[] = await AppDataSource.query(
      `SELECT DISTINCT project_id::text AS id FROM invoice_line_items WHERE invoice_id::text = $1 AND project_id IS NOT NULL`, [id]);

    // Delete record (cascade deletes line items)
    await this.invoiceRepo.remove(invoice);
    await new ProjectService().recalcShipped(projects.map(p => p.id)).catch(() => {});
  }

  async reprocessInvoice(id: string): Promise<Invoice> {
    const invoice = await this.invoiceRepo.findOneBy({ id });
    if (!invoice) throw new Error('Invoice not found');
    if (!invoice.s3_key) throw new Error('Fattura inserita a mano: non c\'è un PDF da rielaborare');

    // Delete existing line items
    await this.lineItemRepo.delete({ invoice_id: id });

    // Reset status
    invoice.status = InvoiceStatus.PROCESSING;
    invoice.error_message = null as any;
    await this.invoiceRepo.save(invoice);

    // Re-process
    this.processInvoice(id).catch(err => {
      console.error(`[INVOICE] Reprocess failed for ${id}:`, err.message);
    });

    return invoice;
  }

  async getStats(filters: {
    company_id?: string;
    company_ids?: string[];
    client_id?: string;
    country?: string;
    start_date?: string;
    end_date?: string;
  } = {}): Promise<any> {
    const whereClause: string[] = ["inv.status = 'processed'"];
    const params: any = {};

    if (filters.company_id) { whereClause.push('inv.company_id = :companyId'); params.companyId = filters.company_id; }
    if (filters.company_ids?.length) { whereClause.push('inv.company_id IN (:...companyIds)'); params.companyIds = filters.company_ids; }
    if (filters.client_id) { whereClause.push('inv.client_id = :clientId'); params.clientId = filters.client_id; }
    if (filters.country) { whereClause.push('cl.country = :country'); params.country = filters.country; }
    if (filters.start_date) { whereClause.push('inv.invoice_date >= :startDate'); params.startDate = filters.start_date; }
    if (filters.end_date) { whereClause.push('inv.invoice_date <= :endDate'); params.endDate = filters.end_date; }

    const where = whereClause.join(' AND ');

    // Revenue by company
    const revenueByCompany = await this.invoiceRepo.createQueryBuilder('inv')
      .select('inv.company_id', 'company_id')
      .addSelect('c.name', 'company_name')
      .addSelect('SUM(inv.total_amount)', 'total')
      .addSelect('COUNT(inv.id)', 'count')
      .leftJoin('inv.company', 'c')
      .leftJoin('inv.client', 'cl')
      .where(where, params)
      .groupBy('inv.company_id')
      .addGroupBy('c.name')
      .orderBy('total', 'DESC')
      .getRawMany();

    // Revenue by client
    const revenueByClient = await this.invoiceRepo.createQueryBuilder('inv')
      .select('inv.client_id', 'client_id')
      .addSelect('cl.name', 'client_name')
      .addSelect('SUM(inv.total_amount)', 'total')
      .addSelect('COUNT(inv.id)', 'count')
      .leftJoin('inv.client', 'cl')
      .where(where + ' AND inv.client_id IS NOT NULL', params)
      .groupBy('inv.client_id')
      .addGroupBy('cl.name')
      .orderBy('total', 'DESC')
      .getRawMany();

    // Revenue by country
    const revenueByCountry = await this.invoiceRepo.createQueryBuilder('inv')
      .select("COALESCE(cl.country, 'N/D')", 'country')
      .addSelect('SUM(inv.total_amount)', 'total')
      .addSelect('COUNT(inv.id)', 'count')
      .leftJoin('inv.client', 'cl')
      .where(where, params)
      .groupBy('cl.country')
      .orderBy('total', 'DESC')
      .getRawMany();

    // Revenue by month
    const revenueByMonth = await this.invoiceRepo.createQueryBuilder('inv')
      .leftJoin('inv.client', 'cl')
      .select("TO_CHAR(inv.invoice_date, 'YYYY-MM')", 'month')
      .addSelect('SUM(inv.total_amount)', 'total')
      .addSelect('COUNT(inv.id)', 'count')
      .where(where + ' AND inv.invoice_date IS NOT NULL', params)
      .groupBy("TO_CHAR(inv.invoice_date, 'YYYY-MM')")
      .orderBy('month', 'DESC')
      .getRawMany();

    // Top articles
    const topArticles = await this.lineItemRepo.createQueryBuilder('li')
      .select('li.article_code', 'article_code')
      .addSelect('li.description', 'description')
      .addSelect('li.unit', 'unit')
      .addSelect('SUM(li.quantity)', 'total_quantity')
      .addSelect('SUM(li.line_total)', 'total_revenue')
      .addSelect('AVG(li.unit_price)', 'avg_price')
      .innerJoin('li.invoice', 'inv')
      .leftJoin('inv.client', 'cl')
      .where(where, params)
      .andWhere('li.article_code IS NOT NULL')
      .andWhere('li.is_down_payment = false')
      .groupBy('li.article_code')
      .addGroupBy('li.description')
      .addGroupBy('li.unit')
      .orderBy('total_revenue', 'DESC')
      .limit(50)
      .getRawMany();

    // Unit totals (m2, pz, etc.)
    const unitTotals = await this.lineItemRepo.createQueryBuilder('li')
      .select('li.unit', 'unit')
      .addSelect('SUM(li.quantity)', 'total_quantity')
      .addSelect('SUM(li.line_total)', 'total_revenue')
      .innerJoin('li.invoice', 'inv')
      .leftJoin('inv.client', 'cl')
      .where(where, params)
      .andWhere('li.is_down_payment = false')
      .groupBy('li.unit')
      .orderBy('total_revenue', 'DESC')
      .getRawMany();

    // Grand totals
    const grandTotal = await this.invoiceRepo.createQueryBuilder('inv')
      .leftJoin('inv.client', 'cl')
      .select('SUM(inv.total_amount)', 'total')
      .addSelect('COUNT(inv.id)', 'count')
      .where(where, params)
      .getRawOne();

    return {
      revenue_by_company: revenueByCompany,
      revenue_by_client: revenueByClient,
      revenue_by_country: revenueByCountry,
      revenue_by_month: revenueByMonth,
      top_articles: topArticles,
      unit_totals: unitTotals,
      grand_total: Number(grandTotal?.total) || 0,
      invoice_count: Number(grandTotal?.count) || 0,
    };
  }

  async askQuestion(question: string): Promise<string> {
    const client = getAnthropicClient();
    if (!client) return 'API Anthropic non configurata. Configura ANTHROPIC_API_KEY per usare l\'assistente AI.';

    // Fetch summary data for context
    const stats = await this.getStats();

    const contextData = JSON.stringify({
      totale_fatturato: stats.grand_total,
      numero_fatture: stats.invoice_count,
      fatturato_per_azienda: stats.revenue_by_company,
      fatturato_per_cliente: stats.revenue_by_client,
      fatturato_per_mese: stats.revenue_by_month,
      articoli_principali: stats.top_articles.slice(0, 20),
      totali_per_unita: stats.unit_totals,
      articoli_da_listino: await new ArticleService().topArticles({}, 30).then(rows => rows.map((a: any) => ({
        azienda: a.company_name, codice: a.code, descrizione: a.description, unita: a.unit,
        prezzo_listino: a.list_price, quantita_venduta: a.quantity, fatturato: a.revenue,
        prezzo_medio_netto: a.avg_net_price, sconto_medio_su_listino: a.avg_discount,
      }))).catch(() => []),
    }, null, 2);

    const aiResponse = await client.messages.create({
      model: 'claude-opus-5',
      max_tokens: 16000,
      messages: [{
        role: 'user',
        content: `Sei un assistente di analisi vendite per un'agenzia di rappresentanza italiana (Primula).
Le aziende rappresentate sono i brand (es. ABK, Flaviker, Novabell, etc.).
I clienti sono i rivenditori/distributori/architetti che comprano.

Ecco i dati delle fatture disponibili:
${contextData}

DOMANDA: ${question}

Rispondi in italiano, in modo chiaro e conciso. Se ci sono numeri, formattali con il separatore delle migliaia (es. 1.234,56 €).
Se non hai abbastanza dati per rispondere, dillo chiaramente.`
      }]
    });

    const textBlock = aiResponse.content.find((b) => b.type === 'text');
    return textBlock?.type === 'text' ? textBlock.text : 'Risposta non disponibile.';
  }

  async getDownloadUrl(id: string): Promise<string> {
    const invoice = await this.invoiceRepo.findOneBy({ id });
    if (!invoice) throw new Error('Invoice not found');
    if (!invoice.s3_key) throw new Error('Questa fattura non ha un PDF');
    return this.s3Service.getDownloadUrl(invoice.s3_key);
  }

  /** An invoice of the same supplier with the same number in the same year, if any. */
  async findSameNumber(companyId: string, number: string | null, date: any, excludeId?: string): Promise<Invoice | null> {
    const n = String(number || '').trim();
    if (!n) return null;
    const year = date ? String(date instanceof Date ? date.toISOString() : date).slice(0, 4) : null;
    const rows = await AppDataSource.query(
      `SELECT id::text AS id FROM invoices
        WHERE company_id::text = $1
          AND lower(regexp_replace(invoice_number, '\\s', '', 'g')) = lower(regexp_replace($2, '\\s', '', 'g'))
          AND ($3::text IS NULL OR invoice_date IS NULL OR to_char(invoice_date, 'YYYY') = $3)
          AND ($4::text IS NULL OR id::text <> $4)
          AND status <> 'error'
        LIMIT 1`,
      [companyId, n, year, excludeId || null],
    );
    return rows.length ? this.invoiceRepo.findOneBy({ id: rows[0].id }) : null;
  }

  /** Invoice entered by hand (no PDF): header now, rows added afterwards. */
  async createManual(data: { company_id: string; client_id?: string | null; invoice_number: string; invoice_date?: string | null; currency?: string | null; notes?: string | null; price_type?: string | null }, userId: string): Promise<Invoice> {
    const number = String(data.invoice_number || '').trim();
    if (!number) throw Object.assign(new Error('Indica il numero della fattura'), { status: 400 });
    const twin = await this.findSameNumber(data.company_id, number, data.invoice_date || null);
    if (twin) {
      throw new DuplicateInvoiceError(
        `Fattura già presente: N. ${twin.invoice_number}${twin.invoice_date ? ` del ${fmtDay(twin.invoice_date)}` : ''}`,
        { id: twin.id, invoice_number: twin.invoice_number, invoice_date: twin.invoice_date },
      );
    }
    const invoice = this.invoiceRepo.create({
      company_id: data.company_id,
      client_id: data.client_id || undefined,
      invoice_number: number,
      invoice_date: (data.invoice_date || null) as any,
      currency: (data.currency || 'EUR').toUpperCase(),
      notes: data.notes || undefined,
      price_type: isPriceType(data.price_type) ? data.price_type : 'retail',
      total_amount: 0,
      status: InvoiceStatus.PROCESSED,
      s3_key: '',
      original_filename: '',
      file_size: 0,
      uploaded_by_user_id: userId,
    } as any);
    return this.invoiceRepo.save(invoice) as any as Promise<Invoice>;
  }

  // ─── Line Item Editing ─────────────────────────────────

  async updateLineItem(invoiceId: string, itemId: string, data: Partial<InvoiceLineItem>): Promise<InvoiceLineItem | null> {
    const item = await this.lineItemRepo.findOne({ where: { id: itemId, invoice_id: invoiceId } });
    if (!item) return null;
    const oldProject = item.project_id;
    Object.assign(item, cleanLine(data));
    if (data.is_down_payment === undefined && (data.description !== undefined || data.article_code !== undefined)) {
      item.is_down_payment = item.is_down_payment || isDownPaymentText(item.description, item.article_code);
    }
    if (data.quantity !== undefined || data.unit_price !== undefined) {
      item.line_total = Number(item.quantity) * Number(item.unit_price);
    }
    await this.lineItemRepo.save(item);
    await this.recalcInvoiceTotal(invoiceId);
    await this.rematchArticles(invoiceId);
    // A link chosen (or removed) by hand is kept; otherwise look for the project offer
    if (!('offer_id' in (data || {}))) await this.linkProjectOffers([invoiceId]).catch(() => {});
    const saved = await this.lineItemRepo.findOne({ where: { id: itemId } });
    await new ProjectService().recalcShipped([oldProject, saved?.project_id]).catch(() => {});
    return saved;
  }

  async addLineItem(invoiceId: string, data: Partial<InvoiceLineItem>): Promise<InvoiceLineItem> {
    const maxLine = await this.lineItemRepo.createQueryBuilder('li')
      .where('li.invoice_id = :id', { id: invoiceId })
      .select('MAX(li.line_number)', 'max')
      .getRawOne();
    const item = this.lineItemRepo.create({
      ...cleanLine(data),
      invoice_id: invoiceId,
      line_number: (Number(maxLine?.max) || 0) + 1,
      line_total: Number(data.quantity || 0) * Number(data.unit_price || 0),
      is_down_payment: data.is_down_payment !== undefined ? !!data.is_down_payment : isDownPaymentText(data.description, data.article_code),
    } as any);
    const saved = await this.lineItemRepo.save(item) as any as InvoiceLineItem;
    await this.recalcInvoiceTotal(invoiceId);
    await this.rematchArticles(invoiceId);
    if (!data?.offer_id) await this.linkProjectOffers([invoiceId]).catch(() => {});
    const fresh = (await this.lineItemRepo.findOne({ where: { id: saved.id } })) || saved;
    await new ProjectService().recalcShipped([fresh.project_id]).catch(() => {});
    return fresh;
  }

  async deleteLineItem(invoiceId: string, itemId: string): Promise<void> {
    const item = await this.lineItemRepo.findOne({ where: { id: itemId, invoice_id: invoiceId } });
    await this.lineItemRepo.delete({ id: itemId, invoice_id: invoiceId });
    await this.recalcInvoiceTotal(invoiceId);
    await new ProjectService().recalcShipped([item?.project_id]).catch(() => {});
  }

  /**
   * Reads the invoice recipient from the extracted text and compares it with existing clients.
   * An unambiguous match is assigned directly; a plausible one is stored as a suggestion
   * for the user to confirm.
   */
  async matchClient(invoiceId: string): Promise<Invoice> {
    const invoice = await this.invoiceRepo.findOneBy({ id: invoiceId });
    if (!invoice) throw new Error('Invoice not found');
    if (!invoice.raw_extracted_text) throw new Error('Invoice text not available');

    const client = getAnthropicClient();
    if (!client) throw new Error('Anthropic API key not configured');

    const knownClients = await this.clientRepo.find({ select: ['id', 'name', 'city', 'country'] });
    const clientList = knownClients
      .map(c => `${c.id} | ${c.name} | ${c.city || ''} | ${c.country || ''}`)
      .join('\n');

    const aiResponse = await client.messages.create({
      model: 'claude-opus-5',
      max_tokens: 16000,
      output_config: { effort: 'low' },
      messages: [{
        role: 'user',
        content: `Find the customer of this invoice among our known clients.

The customer is the invoice RECIPIENT (the buyer: "Cliente", "Destinatario", "Spett.le", "Intestatario", "Sede legale" of the buyer, "Destinazione merce"), NOT the issuer/seller that prints its own name and logo at the top.

INVOICE TEXT:
"""
${invoice.raw_extracted_text.substring(0, 8000)}
"""

KNOWN CLIENTS (id | name | city | country):
${clientList || '(none)'}

Return ONLY valid JSON:
{
  "customer_name": "recipient name as written on the invoice, or null",
  "match_id": "id from KNOWN CLIENTS or null",
  "confidence": "exact" | "likely" | "none"
}

- "exact": clearly the same business (same name ignoring legal suffixes like srl/spa/snc/ltd, case, punctuation, abbreviations).
- "likely": the most similar known client is plausibly the same business but not certain (e.g. partial name, different branch, spelling variant, same city). Use it so a human can confirm.
- "none": no known client is plausibly the recipient; match_id must be null.`
      }]
    });

    const textBlock = aiResponse.content.find((b) => b.type === 'text');
    const responseText = textBlock?.type === 'text' ? textBlock.text : '';
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON found in AI response');
    const parsed = JSON.parse(jsonMatch[0]);

    const matchId = knownClients.some(c => c.id === parsed.match_id) ? parsed.match_id : null;
    invoice.customer_name = parsed.customer_name || null;
    invoice.suggested_client_id = null as any;

    if (matchId && parsed.confidence === 'exact') {
      invoice.client_id = matchId;
      await this.invoiceRepo.save(invoice);
      console.log(`[INVOICE] Matched customer "${parsed.customer_name}" to client ${matchId}`);
      try {
        const { CommissionService } = require('./CommissionService');
        await new CommissionService().calculateInvoiceCommission(invoice.id);
      } catch (e) { /* ignore */ }
    } else {
      if (matchId && parsed.confidence === 'likely') invoice.suggested_client_id = matchId;
      await this.invoiceRepo.save(invoice);
    }
    return invoice;
  }

  async updateInvoiceClient(invoiceId: string, clientId: string | null): Promise<void> {
    await this.invoiceRepo.update(invoiceId, { client_id: clientId as any, suggested_client_id: null as any });
    await this.linkProjectOffers([invoiceId]).catch(() => {});
    // Recalculate commission (rates can depend on client and country)
    try {
      const { CommissionService } = require('./CommissionService');
      const commService = new CommissionService();
      await commService.calculateInvoiceCommission(invoiceId);
    } catch (e) { /* ignore */ }
  }

  /** Kind of price of the whole invoice: the lines without their own type follow it. */
  async updateInvoicePriceType(invoiceId: string, priceType: string | null): Promise<void> {
    if (priceType && !isPriceType(priceType)) throw Object.assign(new Error('Tipo di prezzo non valido'), { status: 400 });
    await this.invoiceRepo.update(invoiceId, { price_type: priceType || null } as any);
  }

  async updateInvoiceTotal(invoiceId: string, total: number): Promise<void> {
    await this.invoiceRepo.update(invoiceId, { total_amount: total });
    // Recalculate commission
    try {
      const { CommissionService } = require('./CommissionService');
      const commService = new CommissionService();
      await commService.calculateInvoiceCommission(invoiceId);
    } catch (e) { /* ignore */ }
  }

  /**
   * Links invoice lines to the project (or promotional) offer of the same client and article,
   * when there is exactly one such offer: the line takes the offer, its project and, if the line
   * has no type of its own, the offer's price type. Lines already linked to an offer are left alone.
   * Returns how many lines were linked.
   */
  async linkProjectOffers(invoiceIds?: string[]): Promise<number> {
    const params: any[] = [];
    let scope = '';
    if (invoiceIds) {
      if (!invoiceIds.length) return 0;
      params.push(invoiceIds);
      scope = `AND li.invoice_id::text = ANY($1::text[])`;
    }
    const rows: any[] = await AppDataSource.query(
      `WITH cand AS (
         SELECT li.id AS line_id, oi.offer_id::text AS offer_id,
                COALESCE(oi.project_id::text, o.project_id::text) AS project_id,
                CASE WHEN oi.promozionale THEN 'promozionale' ELSE oi.tipo_offerta END AS ptype
           FROM invoice_line_items li
           JOIN invoices inv ON inv.id = li.invoice_id
           JOIN offer_items oi ON oi.article_id = li.article_id
           JOIN offers o ON o.id = oi.offer_id AND o.client_id::text = inv.client_id::text
          WHERE li.offer_id IS NULL AND li.article_id IS NOT NULL AND li.is_down_payment = false
            AND inv.client_id IS NOT NULL AND o.status::text <> 'rejected'
            AND (oi.promozionale OR oi.tipo_offerta IN ('progetto', 'promozionale'))
            ${scope}),
       one AS (
         SELECT line_id, MIN(offer_id) AS offer_id, MIN(project_id) AS project_id, MIN(ptype) AS ptype
           FROM cand GROUP BY line_id HAVING COUNT(DISTINCT offer_id) = 1)
       UPDATE invoice_line_items li
          SET offer_id = one.offer_id::uuid,
              project_id = COALESCE(li.project_id, one.project_id::uuid),
              price_type = COALESCE(li.price_type, one.ptype)
         FROM one
        WHERE li.id = one.line_id
        RETURNING li.project_id::text AS project_id`, params);
    const updated = Array.isArray(rows[0]) ? rows[0] : rows;
    if (updated.length) await new ProjectService().recalcShipped(updated.map((r: any) => r.project_id));
    return updated.length;
  }

  private async rematchArticles(invoiceId: string): Promise<void> {
    try {
      await new ArticleService().matchLineItems({ invoiceIds: [invoiceId] });
    } catch (e) {
      console.warn(`[INVOICE] ⚠️ Article match failed for ${invoiceId}:`, (e as Error).message);
    }
  }

  private async recalcInvoiceTotal(invoiceId: string): Promise<void> {
    const items = await this.lineItemRepo.find({ where: { invoice_id: invoiceId } });
    const total = goodsTotal(items);
    await this.invoiceRepo.update(invoiceId, { total_amount: total });
    // Recalculate commission
    try {
      const { CommissionService } = require('./CommissionService');
      const commService = new CommissionService();
      await commService.calculateInvoiceCommission(invoiceId);
    } catch (e) { /* ignore */ }
  }

  /**
   * Down payment lines of invoices read before they were recognised: mark them
   * and recalculate those invoices' totals and commissions. Runs at startup.
   */
  async fixDownPaymentLines(): Promise<number> {
    const res: any = await AppDataSource.query(
      `UPDATE invoice_line_items SET is_down_payment = true
        WHERE is_down_payment = false
          AND (description ~* ${DOWN_PAYMENT_SQL} OR COALESCE(article_code, '') ~* ${DOWN_PAYMENT_SQL} OR COALESCE(raw_text, '') ~* ${DOWN_PAYMENT_SQL})
        RETURNING invoice_id::text AS invoice_id`);
    // An UPDATE answers [rows, count] on Postgres
    const rows: any[] = Array.isArray(res?.[0]) ? res[0] : res;
    const ids = [...new Set(rows.map(r => r.invoice_id))];
    for (const id of ids) await this.recalcInvoiceTotal(id);
    return ids.length;
  }
}
