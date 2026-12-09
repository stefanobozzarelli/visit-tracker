import PDFDocument from 'pdfkit';
import { Readable } from 'stream';
import { PDFDocument as PDFLibDocument } from 'pdf-lib';
import { Visit } from '../entities/Visit';
import { S3Service } from './S3Service';
import { fmtEur, fmtNum } from '../utils/numberFormat';
import { offerShowsTotal } from '../utils/offerTotal';

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png']);
const EMBEDDABLE_IMAGE_EXTS = IMAGE_EXTS; // pdfkit only supports JPG/PNG

/** Files larger than this are linked rather than embedded to avoid OOM / timeouts. */
const MAX_EMBED_BYTES = 8 * 1024 * 1024; // 8 MB

function extOf(filename: string): string {
  return (filename.toLowerCase().split('.').pop() || '').trim();
}

function classifyAttachment(filename: string): 'image' | 'pdf' | 'other' {
  const ext = extOf(filename);
  if (EMBEDDABLE_IMAGE_EXTS.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  return 'other';
}

export class PdfService {
  /**
   * Generate a PDF with one or more visits
   */
  generateVisitsPdf(visits: Visit[], options: { title?: string; generatedAt?: Date } = {}): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const buffers: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });

      doc.on('data', (chunk: Buffer) => buffers.push(chunk));
      doc.on('end', () => {
        const pdfBuffer = Buffer.concat(buffers);
        resolve(pdfBuffer);
      });
      doc.on('error', reject);

      // Group all reports by supplier (company name)
      const supplierGroups: Map<string, { visit: Visit; report: any }[]> = new Map();

      visits.forEach((visit) => {
        if (visit.reports && visit.reports.length > 0) {
          visit.reports.filter(r => r.section !== '__metadata__').forEach(report => {
            const supplierName = report.company?.name || 'N/A';
            if (!supplierGroups.has(supplierName)) supplierGroups.set(supplierName, []);
            supplierGroups.get(supplierName)!.push({ visit, report });
          });
        } else {
          // Visit without reports
          const key = 'N/A';
          if (!supplierGroups.has(key)) supplierGroups.set(key, []);
          supplierGroups.get(key)!.push({ visit, report: null });
        }
      });

      let isFirstPage = true;

      supplierGroups.forEach((entries, supplierName) => {
        if (!isFirstPage) doc.addPage();
        isFirstPage = false;

        // Supplier page header
        doc.fontSize(20).font('Helvetica-Bold').fillColor('#000000')
          .text(`${options.title || 'Report Visite'} — ${supplierName}`, { align: 'center' });
        doc.moveDown(1);

        let prevClientName: string | null = null;

        entries.forEach((entry, idx) => {
          const { visit, report } = entry;
          const clientName = visit.client?.name || 'N/A';

          // New page when the client changes
          if (prevClientName !== null && clientName !== prevClientName) {
            doc.addPage();
            doc.fontSize(14).font('Helvetica-Bold').fillColor('#333333')
              .text(`${supplierName} (cont.)`, { align: 'center' });
            doc.moveDown(0.5);
          } else if (doc.y > 650) {
            // Check page space
            doc.addPage();
            doc.fontSize(14).font('Helvetica-Bold').fillColor('#333333')
              .text(`${supplierName} (cont.)`, { align: 'center' });
            doc.moveDown(0.5);
          }
          prevClientName = clientName;

          // Client name
          doc.fontSize(12).font('Helvetica-Bold').fillColor('#000000')
            .text(visit.client?.name || 'N/A');

          // Visit info
          doc.fontSize(10).font('Helvetica').fillColor('#333333');
          const visitDate = typeof visit.visit_date === 'string'
            ? new Date(visit.visit_date).toLocaleDateString('en-US')
            : visit.visit_date.toLocaleDateString('en-US');
          doc.text(`${visitDate} — ${visit.visited_by_user?.name || 'N/A'}`);
          if ((visit as any).participants) {
            doc.fontSize(9).font('Helvetica').fillColor('#555555')
              .text(`Partecipanti: ${String((visit as any).participants)}`, { width: 480 });
            doc.fontSize(10).fillColor('#333333');
          }
          doc.moveDown(0.2);

          if (report) {
            doc.fontSize(10).font('Helvetica-Bold').fillColor('#0066CC')
              .text(`${report.section}:`);
            doc.fontSize(10).font('Helvetica').fillColor('#000000')
              .text(report.content || '(Nessun contenuto)', { width: 480 });
          }

          doc.moveDown(0.5);

          // Separator between entries of the same client
          const nextEntry = entries[idx + 1];
          const sameClientNext = nextEntry && (nextEntry.visit.client?.name || 'N/A') === clientName;
          if (sameClientNext) {
            doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.3).strokeColor('#cccccc').stroke();
            doc.moveDown(0.4);
          }
        });
      });

      if (visits.length === 0) {
        doc.fontSize(14).font('Helvetica-Bold').text(options.title || 'Report Visite', { align: 'center' });
        doc.moveDown(1);
        doc.fontSize(11).font('Helvetica').text('Nessun dato trovato.', { align: 'center' });
      }

      doc.end();
    });
  }

  /**
   * Genera un PDF per una singola visita
   */
  async generateVisitPdf(visit: Visit): Promise<Buffer> {
    return this.generateVisitsPdf([visit], {
      title: `Visita: ${visit.client?.name}`,
      generatedAt: new Date(),
    });
  }

  /**
   * Genera un PDF per uno o più ordini clienti
   */
  generateOrdersPdf(orders: any[], options: { title?: string; generatedAt?: Date } = {}): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const buffers: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });

      doc.on('data', (chunk: Buffer) => buffers.push(chunk));
      doc.on('end', () => {
        const pdfBuffer = Buffer.concat(buffers);
        resolve(pdfBuffer);
      });
      doc.on('error', reject);

      // Header
      doc.fontSize(24).font('Helvetica-Bold').text(options.title || 'Ordini Clienti', { align: 'center' });
      doc.moveDown(0.5);

      // Data di generazione
      if (options.generatedAt) {
        doc.fontSize(10)
          .font('Helvetica')
          .text(`Generato il: ${options.generatedAt.toLocaleDateString('it-IT')}`, { align: 'right' });
      }

      doc.moveDown(1);

      // Sezione ordini
      orders.forEach((order, index) => {
        if (index > 0) {
          doc.addPage();
        }

        // Info testata
        doc.fontSize(10).font('Helvetica');
        doc.text(`Data Ordine: ${new Date(order.order_date).toLocaleDateString('it-IT')}`);

        // Fornitore - più grande
        doc.fontSize(13).font('Helvetica-Bold');
        doc.text(`Fornitore: ${order.supplier_name || 'N/A'}`);

        // Resto info
        doc.fontSize(10).font('Helvetica');
        doc.text(`Pagamento: ${order.payment_method || 'N/A'}`);
        doc.text(`Status: ${order.status || 'draft'}`);
        if (order.notes) {
          doc.text(`Note: ${order.notes}`);
        }
        doc.moveDown(0.8);

        // Tabella righe ordine
        if (order.items && order.items.length > 0) {
          doc.fontSize(10).font('Helvetica-Bold').fillColor('#000000').text('Righe Ordine:');
          doc.moveDown(0.3);
          this._renderOrderTable(doc, order);
        }

        doc.moveDown(0.8);
      });

      doc.end();
    });
  }

  /**
   * Genera PDF per un singolo ordine
   */
  async generateOrderPdf(order: any): Promise<Buffer> {
    return this.generateOrdersPdf([order], {
      title: `Ordine: ${order.client_name}`,
      generatedAt: new Date(),
    });
  }

  /**
   * Render a single order as a table inside an existing pdfkit document.
   * Reused by generateOrdersPdf and generateVisitsPdfDetailed.
   */
  private _renderOrderTable(doc: any, order: any): void {
    const headers = ['Codice', 'Descrizione', 'Formato', 'UM', 'Qta', 'Prezzo', 'Sconto'];
    const columnWidths = [50, 110, 75, 40, 45, 65, 60];
    const tableLeft = 50;
    const tableWidth = columnWidths.reduce((a, b) => a + b, 0);

    // Header row
    const headerY = doc.y;
    let xPos = tableLeft;
    doc.fontSize(8).font('Helvetica-Bold').fillColor('#333333');
    headers.forEach((header, i) => {
      doc.text(header, xPos, headerY, { width: columnWidths[i], align: 'left', lineBreak: false });
      xPos += columnWidths[i];
    });
    doc.moveDown(0.5);
    doc.moveTo(tableLeft, doc.y).lineTo(tableLeft + tableWidth, doc.y).lineWidth(0.5).strokeColor('#333333').stroke();
    doc.moveDown(0.3);

    // Data rows
    doc.fontSize(8).font('Helvetica').fillColor('#000000');
    (order.items || []).forEach((item: any) => {
      try {
        // Page break check
        if (doc.y > 720) {
          doc.addPage();
          // Repeat mini-header
          const hY = doc.y;
          let hx = tableLeft;
          doc.fontSize(8).font('Helvetica-Bold').fillColor('#333333');
          headers.forEach((h, i) => {
            doc.text(h, hx, hY, { width: columnWidths[i], align: 'left', lineBreak: false });
            hx += columnWidths[i];
          });
          doc.moveDown(0.4);
          doc.moveTo(tableLeft, doc.y).lineTo(tableLeft + tableWidth, doc.y).lineWidth(0.3).stroke();
          doc.moveDown(0.2);
          doc.fontSize(8).font('Helvetica').fillColor('#000000');
        }

        const quantity = typeof item.quantity === 'string' ? parseFloat(item.quantity) : (item.quantity || 0);
        const unitOfMeasure = item.unit_of_measure || '';
        const isCommentRow = quantity === 0 && !unitOfMeasure;
        const yBefore = doc.y;
        xPos = tableLeft;

        if (isCommentRow) {
          doc.font('Helvetica-Oblique').fillColor('#555555');
          doc.text(item.description || '', xPos, yBefore, { width: tableWidth, align: 'left', lineBreak: true });
          doc.font('Helvetica').fillColor('#000000');
        } else {
          const unitPrice = typeof item.unit_price === 'string' ? parseFloat(item.unit_price) : (item.unit_price || 0);
          doc.text((item.article_code || '').substring(0, 10), xPos, yBefore, { width: columnWidths[0], align: 'left', lineBreak: false });
          xPos += columnWidths[0];
          doc.text((item.description || '').substring(0, 30), xPos, yBefore, { width: columnWidths[1], align: 'left', lineBreak: false });
          xPos += columnWidths[1];
          doc.text((item.format || '-').substring(0, 12), xPos, yBefore, { width: columnWidths[2], align: 'left', lineBreak: false });
          xPos += columnWidths[2];
          doc.text(unitOfMeasure.substring(0, 8), xPos, yBefore, { width: columnWidths[3], align: 'center', lineBreak: false });
          xPos += columnWidths[3];
          const qtyStr = fmtNum(quantity, { maximumFractionDigits: 2 });
          doc.text(qtyStr, xPos, yBefore, { width: columnWidths[4], align: 'right', lineBreak: false });
          xPos += columnWidths[4];
          doc.text(fmtEur(unitPrice), xPos, yBefore, { width: columnWidths[5], align: 'right', lineBreak: false });
          xPos += columnWidths[5];
          doc.text((item.discount || '-').toString().substring(0, 10), xPos, yBefore, { width: columnWidths[6], align: 'right', lineBreak: false });
        }
        doc.moveDown(0.4);
      } catch (err) {
        console.error('Error rendering order item:', err);
        doc.moveDown(0.3);
      }
    });

    doc.moveTo(tableLeft, doc.y).lineTo(tableLeft + tableWidth, doc.y).lineWidth(0.5).strokeColor('#666666').stroke();
    doc.moveDown(0.5);
  }

  /**
   * Place an image inside the current pdfkit document with a filename label
   * above it. Computes the remaining vertical space on the page and forces a
   * new page if the image (label + content) would not fit entirely, so that
   * pdfkit does not crop the bottom of the picture.
   */
  private _placeImage(doc: any, buf: Buffer, filename: string): void {
    const MIN_USABLE_HEIGHT = 260;          // never start an image with less space than this
    const LABEL_HEIGHT = 18;                // filename line + small gap
    const BOTTOM_PAD = 12;                  // breathing room before page bottom
    const MAX_IMG_W = 495;
    const MAX_IMG_H = 690;                  // cap on a fresh page (A4 minus margins)

    const pageBottom = doc.page.height - doc.page.margins.bottom;
    let available = pageBottom - doc.y - LABEL_HEIGHT - BOTTOM_PAD;
    if (available < MIN_USABLE_HEIGHT) {
      doc.addPage();
      available = pageBottom - doc.y - LABEL_HEIGHT - BOTTOM_PAD;
    }
    const imgH = Math.min(available, MAX_IMG_H);

    doc.fontSize(9).font('Helvetica-Oblique').fillColor('#555').text(filename);
    doc.moveDown(0.2);
    try {
      doc.image(buf, { fit: [MAX_IMG_W, imgH], align: 'center' });
    } catch (e) {
      doc.fontSize(9).font('Helvetica').fillColor('#a00')
        .text(`(impossibile inserire immagine: ${(e as Error).message})`);
    }
    doc.moveDown(0.6);
  }

  // ─── Email PDF (visit report ready to attach to an email) ──────────────────

  /**
   * Build a self-contained PDF for emailing a visit:
   *   - cover with visit header
   *   - for each report section: text, then embedded images, then links to other files,
   *     then appended PDF attachments, then appended order PDFs (orders of that supplier)
   *   - at the end, the visit-level (direct) attachments
   *
   * When `opts.reportId` is provided, only that section is included and the cover
   * and visit-level attachments are skipped.
   */
  async generateVisitEmailPdf(
    visit: Visit,
    orders: any[],
    opts: { reportId?: string; includeDirectAtts?: boolean } = {},
  ): Promise<Buffer> {
    const s3 = new S3Service();
    const singleSection = !!opts.reportId;

    const reports = (visit.reports || [])
      .filter(r => r.section !== '__metadata__')
      .filter(r => !opts.reportId || r.id === opts.reportId);

    // PDF parts in order; each is a separate PDF buffer that we'll concatenate at the end.
    const parts: Buffer[] = [];

    // Cover page
    if (!singleSection) {
      parts.push(await this._buildEmailCoverPdf(visit));
    } else if (reports.length > 0) {
      // Per-section: still show a prominent cover with meeting details
      parts.push(await this._buildSectionCoverPdf(visit, reports[0]));
    }

    for (const report of reports) {
      const sectionParts = await this._buildSectionEmailParts(visit, report, orders, s3);
      parts.push(...sectionParts);
    }

    // Visit-level direct attachments (general mode only; can be disabled when a
    // supplier filter is active so unrelated visit-wide files aren't included)
    if (!singleSection && opts.includeDirectAtts !== false) {
      const directs = visit.direct_attachments || [];
      if (directs.length > 0) {
        const directParts = await this._buildDirectAttachmentsParts(visit, directs, s3);
        parts.push(...directParts);
      }
    }

    return await this._mergePdfBuffers(parts);
  }

  /**
   * Single supplier-meeting PDF (Supplier Meeting view → "PDF").
   * Same look as the client single-section report: a cover with the meeting
   * header, then the report text with embedded images, links to other files,
   * and finally any PDF attachments appended.
   */
  async generateCompanyVisitPdf(cv: any, opts: { internalParticipants?: string } = {}): Promise<Buffer> {
    const s3 = new S3Service();
    const parts: Buffer[] = [];
    parts.push(await this._buildCompanyVisitCoverPdf(cv, opts.internalParticipants || ''));

    // Re-use the client-visit section renderer: map the supplier meeting onto
    // the visit/report shape it expects.
    const visitLike: any = {
      visit_date: cv.date,
      client: { name: 'Visita fornitore' },
      visited_by_user: cv.created_by_user,
    };
    const atts = [...(cv.attachments || [])].sort((a: any, b: any) =>
      (a.attachment_type === 'pre_visit' ? 0 : 1) - (b.attachment_type === 'pre_visit' ? 0 : 1));
    const reportLike: any = {
      company: cv.company,
      company_id: cv.company_id,
      section: cv.subject || '',
      content: cv.report || '',
      attachments: atts,
    };
    parts.push(...(await this._buildSectionEmailParts(visitLike, reportLike, [], s3)));
    return await this._mergePdfBuffers(parts);
  }

  private _buildCompanyVisitCoverPdf(cv: any, internalParticipants: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const bufs: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });
      doc.on('data', (c: Buffer) => bufs.push(c));
      doc.on('end', () => resolve(Buffer.concat(bufs)));
      doc.on('error', reject);

      const d = cv.date ? new Date(cv.date) : null;
      const dateStr = d && !isNaN(d.getTime()) ? d.toLocaleDateString('it-IT') : '';
      const typeLabel = cv.meeting_type === 'call' ? 'Call' : cv.meeting_type === 'video_call' ? 'Video call' : 'In person';

      doc.moveDown(2);
      doc.fontSize(28).font('Helvetica-Bold').fillColor('#000000')
        .text(cv.company?.name || 'N/A', { align: 'center' });
      doc.moveDown(0.5);
      const cx = 50;
      const cw = doc.page.width - 100;
      doc.moveTo(cx, doc.y).lineTo(cx + cw, doc.y).lineWidth(1.5).strokeColor('#cccccc').stroke();
      doc.moveDown(0.8);

      doc.fontSize(18).font('Helvetica-Bold').fillColor('#333333')
        .text(cv.subject || 'Visita fornitore', { align: 'center' });
      doc.moveDown(0.8);

      doc.fontSize(11).font('Helvetica').fillColor('#666666')
        .text([dateStr, typeLabel, cv.created_by_user?.name].filter(Boolean).join('   ·   '), { align: 'center' });
      if (cv.zone) {
        doc.moveDown(0.3);
        doc.text(`Zona: ${cv.zone}`, { align: 'center' });
      }
      if (internalParticipants) {
        doc.moveDown(0.3);
        doc.text(`Partecipanti interni: ${internalParticipants}`, { align: 'center' });
      }
      if (cv.participants_external) {
        doc.moveDown(0.3);
        doc.text(`Partecipanti esterni: ${String(cv.participants_external)}`, { align: 'center' });
      }
      doc.moveDown(0.4);
      doc.fontSize(8).font('Helvetica-Oblique').fillColor('#999999')
        .text(`Generato il: ${new Date().toLocaleDateString('it-IT')}`, { align: 'center' });

      if (cv.preparation) {
        doc.moveDown(2);
        doc.fontSize(12).font('Helvetica-Bold').fillColor('#000').text('Preparazione', 50);
        doc.moveDown(0.2);
        doc.fontSize(10).font('Helvetica').fillColor('#222')
          .text(String(cv.preparation), { width: 495 });
      }

      doc.end();
    });
  }

  /**
   * Combined report for MULTIPLE visits (Reports page: Export PDF / Condividi /
   * Bozza Outlook). Each visit contributes its full email PDF — same rich output
   * as the single-visit report, so section attachments (images, PDFs, file
   * links) and linked orders are included, not just their filenames.
   */
  async generateVisitsCombinedEmailPdf(
    visits: Visit[],
    ordersMap: Map<string, any[]>,
    opts: { includeDirectAtts?: boolean } = {},
  ): Promise<Buffer> {
    const parts: Buffer[] = [];
    for (const visit of visits) {
      const orders = ordersMap.get(visit.id) || [];
      const perVisit = await this.generateVisitEmailPdf(visit, orders, {
        includeDirectAtts: opts.includeDirectAtts,
      });
      parts.push(perVisit);
    }
    return await this._mergePdfBuffers(parts);
  }

  private async _mergePdfBuffers(buffers: Buffer[]): Promise<Buffer> {
    const merged = await PDFLibDocument.create();
    for (const buf of buffers) {
      try {
        const doc = await PDFLibDocument.load(buf, { ignoreEncryption: true });
        const pages = await merged.copyPages(doc, doc.getPageIndices());
        pages.forEach(p => merged.addPage(p));
      } catch (e) {
        // Skip a corrupt/unsupported PDF part rather than failing the whole export
        console.error('Skipping unmergeable PDF part:', (e as Error).message);
      }
    }
    const bytes = await merged.save();
    return Buffer.from(bytes);
  }

  private _buildEmailCoverPdf(visit: Visit): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const buffers: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });
      doc.on('data', (c: Buffer) => buffers.push(c));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const visitDate = typeof visit.visit_date === 'string'
        ? new Date(visit.visit_date).toLocaleDateString('it-IT')
        : visit.visit_date.toLocaleDateString('it-IT');

      doc.fontSize(22).font('Helvetica-Bold').fillColor('#000000')
        .text(`Report visita — ${visit.client?.name || 'N/A'}`, { align: 'center' });
      doc.moveDown(0.6);
      doc.fontSize(11).font('Helvetica').fillColor('#444444')
        .text(`Data: ${visitDate}`, { align: 'center' });
      doc.text(`Sales rep: ${visit.visited_by_user?.name || 'N/A'}`, { align: 'center' });
      if ((visit as any).participants) {
        doc.text(`Partecipanti: ${String((visit as any).participants)}`, { align: 'center' });
      }
      doc.text(`Generato il: ${new Date().toLocaleDateString('it-IT')}`, { align: 'center' });
      doc.moveDown(1);

      if ((visit as any).preparation) {
        doc.fontSize(12).font('Helvetica-Bold').fillColor('#000').text('Preparazione');
        doc.moveDown(0.2);
        doc.fontSize(10).font('Helvetica').fillColor('#222')
          .text(String((visit as any).preparation), { width: 495 });
      }

      doc.end();
    });
  }

  /** Cover page for a single-section email PDF: shows meeting header prominently. */
  private _buildSectionCoverPdf(visit: Visit, report: any): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const bufs: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });
      doc.on('data', (c: Buffer) => bufs.push(c));
      doc.on('end', () => resolve(Buffer.concat(bufs)));
      doc.on('error', reject);

      const visitDate = typeof visit.visit_date === 'string'
        ? new Date(visit.visit_date).toLocaleDateString('it-IT')
        : visit.visit_date.toLocaleDateString('it-IT');

      // Big client name
      doc.moveDown(2);
      doc.fontSize(28).font('Helvetica-Bold').fillColor('#000000')
        .text(visit.client?.name || 'N/A', { align: 'center' });
      doc.moveDown(0.5);

      // Divider line
      const cx = 50;
      const cw = doc.page.width - 100;
      doc.moveTo(cx, doc.y).lineTo(cx + cw, doc.y).lineWidth(1.5).strokeColor('#cccccc').stroke();
      doc.moveDown(0.8);

      // Supplier name
      doc.fontSize(22).font('Helvetica-Bold').fillColor('#333333')
        .text(report.company?.name || 'N/A', { align: 'center' });
      doc.moveDown(0.5);

      // Section label
      doc.fontSize(14).font('Helvetica').fillColor('#555555')
        .text(report.section || '', { align: 'center' });
      doc.moveDown(0.8);

      // Date + Sales rep
      doc.fontSize(11).font('Helvetica').fillColor('#666666')
        .text(`${visitDate}   ·   ${visit.visited_by_user?.name || ''}`, { align: 'center' });
      if ((visit as any).participants) {
        doc.moveDown(0.3);
        doc.fontSize(11).font('Helvetica').fillColor('#666666')
          .text(`Partecipanti: ${String((visit as any).participants)}`, { align: 'center' });
      }
      doc.moveDown(0.4);
      doc.fontSize(8).font('Helvetica-Oblique').fillColor('#999999')
        .text(`Generato il: ${new Date().toLocaleDateString('it-IT')}`, { align: 'center' });

      doc.end();
    });
  }

  private async _buildSectionEmailParts(
    visit: Visit,
    report: any,
    orders: any[],
    s3: S3Service,
  ): Promise<Buffer[]> {
    const parts: Buffer[] = [];

    const attachments = report.attachments || [];

    // Pre-fetch image buffers and link URLs; classify PDFs to merge after the text part.
    const images: { att: any; buf: Buffer }[] = [];
    const otherLinks: { filename: string; url: string }[] = [];
    const pdfBuffers: Buffer[] = [];

    for (const att of attachments) {
      const kind = classifyAttachment(att.filename || '');
      try {
        if (kind === 'image') {
          const buf = await s3.getObjectBuffer(att.s3_key, MAX_EMBED_BYTES);
          images.push({ att, buf });
        } else if (kind === 'pdf') {
          const buf = await s3.getObjectBuffer(att.s3_key, MAX_EMBED_BYTES);
          pdfBuffers.push(buf);
        } else {
          const url = await s3.getDownloadUrl(att.s3_key, 7 * 24 * 3600); // 7 days
          otherLinks.push({ filename: att.filename, url });
        }
      } catch (e) {
        const tooLarge = (e as Error).message === 'FILE_TOO_LARGE';
        if (tooLarge) {
          // File too large to embed — add a presigned download link instead
          try {
            const url = await s3.getDownloadUrl(att.s3_key, 7 * 24 * 3600);
            otherLinks.push({ filename: `${att.filename} (file grande — link esterno)`, url });
          } catch {
            otherLinks.push({ filename: `${att.filename} (non disponibile)`, url: '' });
          }
        } else {
          otherLinks.push({ filename: `${att.filename} (non disponibile)`, url: '' });
        }
      }
    }

    // Text + images part
    parts.push(await this._buildSectionTextPdf(visit, report, images, otherLinks));

    // Then append the PDF attachments of this section
    parts.push(...pdfBuffers);

    // Then append PDFs of the orders linked to this supplier
    const sectionOrders = (orders || []).filter(
      o => o.supplier_id === report.company_id || o.supplier_id === report.company?.id,
    );
    for (const ord of sectionOrders) {
      try {
        const ordPdf = await this.generateOrderPdf(ord);
        parts.push(ordPdf);
      } catch (e) {
        console.error('Failed to generate order PDF for email:', (e as Error).message);
      }
    }

    return parts;
  }

  private _buildSectionTextPdf(
    visit: Visit,
    report: any,
    images: { att: any; buf: Buffer }[],
    otherLinks: { filename: string; url: string }[],
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const buffers: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });
      doc.on('data', (c: Buffer) => buffers.push(c));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      // Section header
      doc.fontSize(18).font('Helvetica-Bold').fillColor('#000000')
        .text(`${report.company?.name || 'N/A'} — ${report.section || ''}`);
      doc.moveDown(0.4);
      const visitDate = typeof visit.visit_date === 'string'
        ? new Date(visit.visit_date).toLocaleDateString('it-IT')
        : visit.visit_date.toLocaleDateString('it-IT');
      doc.fontSize(10).font('Helvetica').fillColor('#666')
        .text(`${visit.client?.name || ''} · ${visitDate} · ${visit.visited_by_user?.name || ''}`);
      doc.moveDown(0.8);

      // Body
      doc.fontSize(11).font('Helvetica').fillColor('#222')
        .text(report.content || '(nessun contenuto)', { width: 495 });
      doc.moveDown(0.8);

      // Embedded images
      if (images.length > 0) {
        doc.fontSize(11).font('Helvetica-Bold').fillColor('#000').text('Allegati (immagini):');
        doc.moveDown(0.3);
        for (const { att, buf } of images) {
          this._placeImage(doc, buf, att.filename || '');
        }
      }

      // Links for non-embeddable files
      if (otherLinks.length > 0) {
        if (doc.y > 700) doc.addPage();
        doc.fontSize(11).font('Helvetica-Bold').fillColor('#000').text('Altri allegati:');
        doc.moveDown(0.3);
        doc.fontSize(10).font('Helvetica').fillColor('#333');
        for (const lk of otherLinks) {
          if (lk.url) {
            doc.fillColor('#0066CC')
              .text(`• ${lk.filename}`, { link: lk.url, underline: true });
            doc.fillColor('#333');
          } else {
            doc.text(`• ${lk.filename}`);
          }
        }
        doc.fontSize(8).font('Helvetica-Oblique').fillColor('#888').moveDown(0.4)
          .text('(I link sono validi 7 giorni dalla generazione del PDF.)');
      }

      doc.end();
    });
  }

  private async _buildDirectAttachmentsParts(
    visit: Visit,
    directs: any[],
    s3: S3Service,
  ): Promise<Buffer[]> {
    const parts: Buffer[] = [];

    const images: { att: any; buf: Buffer }[] = [];
    const otherLinks: { filename: string; url: string }[] = [];
    const pdfBuffers: Buffer[] = [];

    for (const att of directs) {
      const kind = classifyAttachment(att.filename || '');
      try {
        if (kind === 'image') {
          const buf = await s3.getObjectBuffer(att.s3_key, MAX_EMBED_BYTES);
          images.push({ att, buf });
        } else if (kind === 'pdf') {
          const buf = await s3.getObjectBuffer(att.s3_key, MAX_EMBED_BYTES);
          pdfBuffers.push(buf);
        } else {
          const url = await s3.getDownloadUrl(att.s3_key, 7 * 24 * 3600);
          otherLinks.push({ filename: att.filename, url });
        }
      } catch (e) {
        const tooLarge = (e as Error).message === 'FILE_TOO_LARGE';
        if (tooLarge) {
          try {
            const url = await s3.getDownloadUrl(att.s3_key, 7 * 24 * 3600);
            otherLinks.push({ filename: `${att.filename} (file grande — link esterno)`, url });
          } catch {
            otherLinks.push({ filename: `${att.filename} (non disponibile)`, url: '' });
          }
        } else {
          otherLinks.push({ filename: `${att.filename} (non disponibile)`, url: '' });
        }
      }
    }

    parts.push(await new Promise<Buffer>((resolve, reject) => {
      const bufs: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });
      doc.on('data', (c: Buffer) => bufs.push(c));
      doc.on('end', () => resolve(Buffer.concat(bufs)));
      doc.on('error', reject);

      doc.fontSize(18).font('Helvetica-Bold').fillColor('#000').text('Allegati generali della visita');
      doc.moveDown(0.6);

      if (images.length > 0) {
        doc.fontSize(11).font('Helvetica-Bold').fillColor('#000').text('Immagini:');
        doc.moveDown(0.3);
        for (const { att, buf } of images) {
          this._placeImage(doc, buf, att.filename || '');
        }
      }

      if (otherLinks.length > 0) {
        if (doc.y > 700) doc.addPage();
        doc.fontSize(11).font('Helvetica-Bold').fillColor('#000').text('Altri file:');
        doc.moveDown(0.3);
        doc.fontSize(10).font('Helvetica').fillColor('#333');
        for (const lk of otherLinks) {
          if (lk.url) {
            doc.fillColor('#0066CC').text(`• ${lk.filename}`, { link: lk.url, underline: true });
            doc.fillColor('#333');
          } else {
            doc.text(`• ${lk.filename}`);
          }
        }
        doc.fontSize(8).font('Helvetica-Oblique').fillColor('#888').moveDown(0.4)
          .text('(I link sono validi 7 giorni dalla generazione del PDF.)');
      }

      doc.end();
    }));

    parts.push(...pdfBuffers);
    return parts;
  }

  // ─── Detailed PDF for Reports export (text + attachment names + orders) ─────

  /**
   * Like generateVisitsPdf but enriched with:
   *  - Attachment file names per report section
   *  - Order line items per supplier
   *  - General visit attachments at the end of each visit (when includeDirectAtts = true)
   *
   * Does NOT download anything from S3 – attachment names come from the
   * already-loaded metadata.
   */
  async generateVisitsPdfDetailed(
    visits: Visit[],
    ordersMap: Map<string, any[]>,   // visitId → orders[]
    options: { title?: string; includeDirectAtts?: boolean } = {},
  ): Promise<Buffer> {
    const s3 = new S3Service();

    // ── Phase 1: pre-fetch images from S3 ────────────────────────────────────
    // reportId → { images: [{att, buf}], otherFilenames: string[] }
    type AttData = { images: { att: any; buf: Buffer }[]; otherFilenames: string[] };
    const reportAttMap = new Map<string, AttData>();

    // visitId → images for direct attachments
    const directImgMap = new Map<string, { att: any; buf: Buffer }[]>();

    for (const visit of visits) {
      for (const report of (visit.reports || []).filter((r: any) => r.section !== '__metadata__')) {
        const images: { att: any; buf: Buffer }[] = [];
        const otherFilenames: string[] = [];
        for (const att of (report.attachments || [])) {
          const kind = classifyAttachment(att.filename || '');
          if (kind === 'image') {
            try {
              const buf = await s3.getObjectBuffer(att.s3_key, MAX_EMBED_BYTES);
              images.push({ att, buf });
            } catch {
              otherFilenames.push(att.filename || '(file non disponibile)');
            }
          } else {
            otherFilenames.push(att.filename || '');
          }
        }
        reportAttMap.set(report.id, { images, otherFilenames });
      }

      if (options.includeDirectAtts) {
        const imgs: { att: any; buf: Buffer }[] = [];
        for (const att of (visit.direct_attachments || [])) {
          const kind = classifyAttachment(att.filename || '');
          if (kind === 'image') {
            try {
              const buf = await s3.getObjectBuffer(att.s3_key, MAX_EMBED_BYTES);
              imgs.push({ att, buf });
            } catch { /* skip oversized/unavailable */ }
          }
        }
        directImgMap.set(visit.id, imgs);
      }
    }

    // ── Phase 2: build PDF synchronously ─────────────────────────────────────
    return new Promise((resolve, reject) => {
      const buffers: Buffer[] = [];
      const doc = new PDFDocument({ margin: 50 });
      doc.on('data', (chunk: Buffer) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      if (visits.length === 0) {
        doc.fontSize(14).font('Helvetica-Bold').text(options.title || 'Report Visite', { align: 'center' });
        doc.moveDown(1);
        doc.fontSize(11).font('Helvetica').text('Nessun dato trovato.', { align: 'center' });
        doc.end();
        return;
      }

      // Group by supplier
      const supplierGroups: Map<string, { visit: Visit; report: any }[]> = new Map();
      visits.forEach(visit => {
        if (visit.reports && visit.reports.length > 0) {
          visit.reports.filter((r: any) => r.section !== '__metadata__').forEach((report: any) => {
            const supplierName = report.company?.name || 'N/A';
            if (!supplierGroups.has(supplierName)) supplierGroups.set(supplierName, []);
            supplierGroups.get(supplierName)!.push({ visit, report });
          });
        }
      });

      let isFirstPage = true;

      supplierGroups.forEach((entries, supplierName) => {
        if (!isFirstPage) doc.addPage();
        isFirstPage = false;

        // Supplier header
        doc.fontSize(18).font('Helvetica-Bold').fillColor('#000000')
          .text(`${options.title || 'Report Visite'} — ${supplierName}`, { align: 'center' });
        doc.fontSize(8).font('Helvetica').fillColor('#aaaaaa')
          .text(`con allegati e ordini`, { align: 'center' });
        doc.moveDown(1);

        let prevClientName: string | null = null;

        entries.forEach((entry, idx) => {
          const { visit, report } = entry;
          const clientName = visit.client?.name || 'N/A';

          // Page break on client change or insufficient space
          if (prevClientName !== null && clientName !== prevClientName) {
            doc.addPage();
            doc.fontSize(14).font('Helvetica-Bold').fillColor('#333333')
              .text(`${supplierName} (cont.)`, { align: 'center' });
            doc.moveDown(0.5);
          } else if (doc.y > 630) {
            doc.addPage();
            doc.fontSize(14).font('Helvetica-Bold').fillColor('#333333')
              .text(`${supplierName} (cont.)`, { align: 'center' });
            doc.moveDown(0.5);
          }
          prevClientName = clientName;

          // Client name + visit meta
          doc.fontSize(12).font('Helvetica-Bold').fillColor('#000000').text(clientName);
          const visitDate = typeof visit.visit_date === 'string'
            ? new Date(visit.visit_date).toLocaleDateString('it-IT')
            : visit.visit_date.toLocaleDateString('it-IT');
          doc.fontSize(10).font('Helvetica').fillColor('#333333')
            .text(`${visitDate} — ${visit.visited_by_user?.name || 'N/A'}`);
          if ((visit as any).participants) {
            doc.fontSize(9).font('Helvetica').fillColor('#555555')
              .text(`Partecipanti: ${String((visit as any).participants)}`, { width: 480 });
          }
          doc.moveDown(0.2);

          // Section label + content
          doc.fontSize(10).font('Helvetica-Bold').fillColor('#0066CC').text(`${report.section}:`);
          doc.fontSize(10).font('Helvetica').fillColor('#000000')
            .text(report.content || '(Nessun contenuto)', { width: 480 });
          doc.moveDown(0.4);

          // ── Attachments: embedded images + filenames for others ───────────
          const attData = reportAttMap.get(report.id);
          if (attData) {
            if (attData.images.length > 0) {
              doc.fontSize(9).font('Helvetica-Bold').fillColor('#555555').text('Foto allegate:');
              doc.moveDown(0.2);
              for (const { att, buf } of attData.images) {
                this._placeImage(doc, buf, att.filename || '');
              }
            }
            if (attData.otherFilenames.length > 0) {
              doc.fontSize(9).font('Helvetica-Bold').fillColor('#555555').text('Altri allegati:');
              attData.otherFilenames.forEach((name: string) => {
                doc.fontSize(9).font('Helvetica').fillColor('#555555').text(`• ${name}`, { indent: 8 });
              });
              doc.moveDown(0.3);
            }
          }

          // ── Orders for this supplier in this visit ────────────────────────
          const visitOrders = (ordersMap.get(visit.id) || [])
            .filter((o: any) => o.supplier_id === report.company_id || o.supplier?.id === report.company_id);

          if (visitOrders.length > 0) {
            if (doc.y > 650) doc.addPage();
            doc.fontSize(9).font('Helvetica-Bold').fillColor('#333333').text('Ordini:');
            doc.moveDown(0.2);
            visitOrders.forEach((order: any) => {
              if (doc.y > 650) doc.addPage();
              doc.fontSize(9).font('Helvetica-Bold').fillColor('#000000')
                .text(`Ordine del ${new Date(order.order_date).toLocaleDateString('it-IT')}${order.payment_method ? ' — ' + order.payment_method : ''}  [${order.status || 'draft'}]`);
              if (order.notes) {
                doc.fontSize(8).font('Helvetica-Oblique').fillColor('#555555').text(order.notes);
              }
              doc.moveDown(0.2);
              this._renderOrderTable(doc, order);
            });
          }

          // Separator between same-client entries
          const nextEntry = entries[idx + 1];
          const sameClientNext = nextEntry && (nextEntry.visit.client?.name || 'N/A') === clientName;
          if (sameClientNext) {
            doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.3).strokeColor('#cccccc').stroke();
            doc.moveDown(0.4);
          }

          // ── General (direct) attachments – shown once per visit ───────────
          if (options.includeDirectAtts) {
            const isLastReportOfVisit = !entries.slice(idx + 1).some(e => e.visit.id === visit.id);
            if (isLastReportOfVisit) {
              const directImgs = directImgMap.get(visit.id) || [];
              if (directImgs.length > 0) {
                doc.moveDown(0.3);
                doc.fontSize(9).font('Helvetica-Bold').fillColor('#555').text('Foto generali della visita:');
                doc.moveDown(0.2);
                for (const { att, buf } of directImgs) {
                  this._placeImage(doc, buf, att.filename || '');
                }
              }
              // Non-image direct attachments (filenames only)
              const directOthers = (visit.direct_attachments || [])
                .filter((a: any) => a.filename && classifyAttachment(a.filename) !== 'image');
              if (directOthers.length > 0) {
                doc.fontSize(9).font('Helvetica-Bold').fillColor('#555').text('Altri allegati generali:');
                directOthers.forEach((a: any) => {
                  doc.fontSize(9).font('Helvetica').fillColor('#555').text(`• ${a.filename}`, { indent: 8 });
                });
                doc.moveDown(0.4);
              }
            }
          }
        });
      });

      doc.end();
    });
  }

  // ─── Private helper for table-based PDFs ───────────────────────────────────

  private _generateTablePdf(
    title: string,
    headers: { label: string; width: number }[],
    rows: string[][],
    options: { generatedAt?: Date; landscape?: boolean; groupByIndex?: number } = {},
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const buffers: Buffer[] = [];
      const isLandscape = options.landscape !== false;
      const doc = new PDFDocument({
        margin: 30,
        layout: isLandscape ? 'landscape' : 'portrait',
        size: 'A4',
      });

      doc.on('data', (chunk: Buffer) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const tableLeft = 30;
      const totalWidth = headers.reduce((sum, h) => sum + h.width, 0);
      const pageBottom = isLandscape ? 540 : 780;
      const ROW_HEIGHT = 14;
      const FONT_SIZE = 7;

      const drawPageTitle = (pageTitle: string) => {
        doc.fontSize(14).font('Helvetica-Bold').text(pageTitle, { align: 'center' });
        doc.moveDown(0.5);
      };

      const drawHeaders = () => {
        const headerY = doc.y;
        let xPos = tableLeft;
        doc.fontSize(FONT_SIZE).font('Helvetica-Bold').fillColor('#333333');
        headers.forEach((h) => {
          doc.text(h.label, xPos, headerY, { width: h.width, height: ROW_HEIGHT, align: 'left', ellipsis: true });
          xPos += h.width;
        });
        const lineY = headerY + ROW_HEIGHT + 2;
        doc.moveTo(tableLeft, lineY).lineTo(tableLeft + totalWidth, lineY).lineWidth(0.5).stroke();
        doc.y = lineY + 4;
      };

      const drawRows = (dataRows: string[][]) => {
        let rowIndex = 0;
        dataRows.forEach((row) => {
          if (doc.y + ROW_HEIGHT > pageBottom) {
            doc.addPage();
            drawHeaders();
          }
          const rowY = doc.y;
          if (rowIndex % 2 === 0) {
            doc.save();
            doc.rect(tableLeft, rowY - 1, totalWidth, ROW_HEIGHT).fill('#f8f8f8');
            doc.restore();
          }
          let xPos = tableLeft;
          doc.fontSize(FONT_SIZE).font('Helvetica').fillColor('#000000');
          headers.forEach((h, i) => {
            const cellText = (row[i] || '').substring(0, 50);
            doc.text(cellText, xPos, rowY, { width: h.width - 4, height: ROW_HEIGHT, align: 'left', ellipsis: true });
            xPos += h.width;
          });
          doc.y = rowY + ROW_HEIGHT;
          rowIndex++;
        });
        // Footer line
        doc.moveDown(0.3);
        doc.moveTo(tableLeft, doc.y).lineTo(tableLeft + totalWidth, doc.y).lineWidth(0.5).stroke();
        doc.moveDown(0.2);
        doc.fontSize(7).font('Helvetica').fillColor('#666666')
          .text(`${dataRows.length} records`, { align: 'right' });
        doc.fillColor('#000000');
      };

      // Group by supplier (or other column) — one page per group
      if (options.groupByIndex !== undefined && options.groupByIndex >= 0) {
        const gi = options.groupByIndex;
        const groups: Map<string, string[][]> = new Map();
        rows.forEach((row) => {
          const key = row[gi] || 'N/A';
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key)!.push(row);
        });

        let isFirst = true;
        groups.forEach((groupRows, groupName) => {
          if (!isFirst) doc.addPage();
          isFirst = false;
          drawPageTitle(`${title} — ${groupName}`);
          drawHeaders();
          drawRows(groupRows);
        });

        if (rows.length === 0) {
          drawPageTitle(title);
          doc.fontSize(10).font('Helvetica').text('No data', { align: 'center' });
        }
      } else {
        drawPageTitle(title);
        drawHeaders();
        drawRows(rows);
      }

      doc.end();
    });
  }

  // ─── Entity PDF generators ────────────────────────────────────────────────

  /**
   * Generate PDF for clients list
   */
  generateClientsPdf(
    clients: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: 'Name', width: 140 },
      { label: 'Country', width: 80 },
      { label: 'City', width: 100 },
      { label: 'Role', width: 100 },
      { label: 'Contacts', width: 60 },
      { label: 'Has Showroom', width: 80 },
    ];
    const rows = clients.map((c) => [
      c.name || '',
      c.country || '',
      c.city || '',
      c.role || '',
      String(c.contacts?.length ?? 0),
      c.showroom ? 'Yes' : 'No',
    ]);
    return this._generateTablePdf(options.title || 'Clients Report', headers, rows, {});
  }

  /**
   * Generate PDF for showrooms list
   */
  generateShowroomsPdf(
    showrooms: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: 'Name', width: 120 },
      { label: 'Client', width: 100 },
      { label: 'Supplier', width: 100 },
      { label: 'Status', width: 70 },
      { label: 'Type', width: 70 },
      { label: 'SQM', width: 50 },
      { label: 'City', width: 80 },
      { label: 'Area', width: 80 },
    ];
    const rows = showrooms.map((s) => [
      s.name || '',
      s.client?.name || s.client_name || '',
      s.supplier?.name || s.supplier_name || '',
      s.status || '',
      s.type || '',
      s.sqm != null ? String(s.sqm) : '',
      s.city || '',
      s.area || '',
    ]);
    return this._generateTablePdf(options.title || 'Showrooms Report', headers, rows, {
      groupByIndex: 2, // group by Supplier column
    });
  }

  /**
   * Generate PDF for projects list
   */
  generateProjectsPdf(
    projects: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: '#', width: 40 },
      { label: 'Code', width: 70 },
      { label: 'Name', width: 120 },
      { label: 'Supplier', width: 110 },
      { label: 'Client', width: 90 },
      { label: 'Status', width: 70 },
      { label: 'Country', width: 80 },
      { label: 'Type', width: 90 },
      { label: 'Value', width: 80 },
    ];
    const rows = projects.map((p) => [
      p.project_number != null ? String(p.project_number) : '',
      p.project_code || '',
      p.project_name || '',
      p.supplier?.name || '',
      p.client?.name || '',
      p.status || '',
      p.country || '',
      p.project_type || '',
      p.project_value != null ? fmtNum(p.project_value, { maximumFractionDigits: 2 }) : '',
    ]);
    return this._generateTablePdf(options.title || 'Projects Report', headers, rows, {
      groupByIndex: 3, // group by Supplier column
    });
  }

  /**
   * Generate PDF for claims list
   */
  generateClaimsPdf(
    claims: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: 'Date', width: 90 },
      { label: 'Client', width: 130 },
      { label: 'Company', width: 130 },
      { label: 'Status', width: 90 },
      { label: 'Comments', width: 200 },
    ];
    const rows = claims.map((c) => [
      c.date ? new Date(c.date).toLocaleDateString('en-US') : '',
      c.client?.name || c.client_name || '',
      c.company?.name || c.company_name || '',
      c.status || '',
      c.comments || c.description || '',
    ]);
    return this._generateTablePdf(options.title || 'Claims Report', headers, rows, {
      groupByIndex: 2, // group by Company column
    });
  }

  /**
   * Generate PDF for filtered orders list (table/summary view)
   */
  generateFilteredOrdersPdf(
    orders: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: 'Date', width: 90 },
      { label: 'Supplier', width: 120 },
      { label: 'Client', width: 120 },
      { label: 'Status', width: 80 },
      { label: 'Payment', width: 100 },
      { label: 'Total', width: 80 },
    ];
    const rows = orders.map((o) => [
      o.order_date ? new Date(o.order_date).toLocaleDateString('en-US') : '',
      o.supplier_name || o.supplier?.name || '',
      o.client_name || o.client?.name || '',
      o.status || '',
      o.payment_method || '',
      o.total != null ? fmtEur(o.total) : '',
    ]);
    return this._generateTablePdf(options.title || 'Orders Summary', headers, rows, {
      groupByIndex: 1, // group by Supplier column
    });
  }

  /**
   * Generate PDF for company visits list
   */
  generateCompanyVisitsPdf(
    visits: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: 'Date', width: 90 },
      { label: 'Company', width: 130 },
      { label: 'Subject', width: 180 },
      { label: 'Status', width: 80 },
      { label: 'Participants', width: 150 },
    ];
    const rows = visits.map((v) => [
      v.visit_date ? new Date(v.visit_date).toLocaleDateString('en-US') : '',
      v.company?.name || v.company_name || '',
      v.subject || '',
      v.status || '',
      Array.isArray(v.participants)
        ? v.participants.map((p: any) => p.name || p).join(', ')
        : (v.participants || ''),
    ]);
    return this._generateTablePdf(options.title || 'Company Visits Report', headers, rows, {
      groupByIndex: 1, // group by Company column
    });
  }

  /**
   * Generate PDF for tasks list
   */
  generateTasksPdf(
    tasks: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: 'Title', width: 150 },
      { label: 'Status', width: 80 },
      { label: 'Due Date', width: 90 },
      { label: 'Assigned To', width: 100 },
      { label: 'Client', width: 110 },
      { label: 'Company', width: 110 },
    ];
    const rows = tasks.map((t) => [
      t.title || '',
      t.status || '',
      t.due_date ? new Date(t.due_date).toLocaleDateString('en-US') : '',
      t.assigned_to?.name || t.assigned_to_name || '',
      t.client?.name || t.client_name || '',
      t.company?.name || t.company_name || '',
    ]);
    return this._generateTablePdf(options.title || 'Tasks Report', headers, rows, {
      groupByIndex: 5, // group by Company column
    });
  }

  /**
   * Generate PDF for offers list
   */
  generateOffersPdf(
    offers: any[],
    options: { title?: string; generatedAt?: Date } = {},
  ): Promise<Buffer> {
    const headers = [
      { label: 'Date', width: 70 },
      { label: 'Client', width: 110 },
      { label: 'Supplier', width: 95 },
      { label: 'Title', width: 110 },
      { label: 'Project', width: 100 },
      { label: 'Status', width: 70 },
      { label: 'Items', width: 45 },
      { label: 'Total', width: 80 },
      { label: 'Valid Until', width: 75 },
    ];
    const rows = offers.map((o) => [
      o.offer_date ? new Date(o.offer_date).toLocaleDateString('en-US') : '',
      o.client?.name || '',
      o.company?.name || '',
      o.title || '',
      o.project?.project_name || '',
      o.status || '',
      String(o.items?.length || 0),
      !offerShowsTotal(o) ? '-' : o.total_amount != null ? fmtNum(o.total_amount, { maximumFractionDigits: 2 }) : '0',
      o.valid_until ? new Date(o.valid_until).toLocaleDateString('en-US') : '',
    ]);
    return this._generateTablePdf(options.title || 'Offers Report', headers, rows, {
      groupByIndex: 2, // group by Supplier column
    });
  }

  /**
   * Converte il buffer in uno stream leggibile
   */
  bufferToStream(buffer: Buffer): Readable {
    const readable = new Readable();
    readable.push(buffer);
    readable.push(null);
    return readable;
  }
}
