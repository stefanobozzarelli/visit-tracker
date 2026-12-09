import { Router, Request, Response } from 'express';
import { OfferService } from '../services/OfferService';
import { S3Service } from '../services/S3Service';
import { PdfService } from '../services/PdfService';
import { ExcelService } from '../services/ExcelService';
import { PermissionService } from '../services/PermissionService';
import { ProjectService } from '../services/ProjectService';
import { authMiddleware } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { canAccessClient, deny } from '../utils/access';
import { isPriceType } from '../utils/priceTypes';

/** Same kinds of price as the invoice lines; "promozionale" is kept in sync with the old promo flag. */
function offerPriceType(tipo: any, promo: any): { tipo_offerta: string; promozionale: boolean } {
  const t = isPriceType(tipo) ? tipo : 'retail';
  const isPromo = t === 'promozionale' || (!!promo && t === 'retail');
  return { tipo_offerta: isPromo ? 'promozionale' : t, promozionale: isPromo };
}
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { MAX_UPLOAD_BYTES } from '../config/uploads';

const router = Router();
const offerService = new OfferService();
const permissionService = new PermissionService();
const s3Service = new S3Service();
const pdfService = new PdfService();
const excelService = new ExcelService();
const projectService = new ProjectService();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });

// Recompute the linked project's auto value (if any) after an offer's total changes.
async function recalcLinkedProject(offerId: string): Promise<void> {
  try {
    const offer = await offerService.getOfferById(offerId);
    if (offer?.project_id) {
      await projectService.recalcValue(offer.project_id);
    }
  } catch {
    // non-fatal
  }
}

const cleanTitle = (v: any): string | null => {
  const t = v == null ? '' : String(v).trim();
  return t ? t.slice(0, 200) : null;
};
// true / false chosen by hand, anything else = automatic
const cleanShowTotal = (v: any): boolean | null => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null);

// ─── Export endpoints (must be before /:id routes) ───────────────────────────

/**
 * POST /api/offers/export-pdf
 * Export filtered offers to PDF
 */
router.post('/export-pdf', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { client_id, company_id, status, offer_id } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const filters: any = {};
    if (client_id) filters.client_id = client_id;
    if (company_id) filters.company_id = company_id;
    if (status) filters.status = status;

    let offers: any[];
    if (offer_id) {
      const one = await offerService.getOfferById(String(offer_id));
      offers = one ? [one] : [];
    } else {
      offers = await offerService.getOffers(filters);
    }
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        offers = offers.filter(o => o.client_id && visibleClientIds.includes(o.client_id));
      }
    }
    const buffer = await (pdfService as any).generateOffersPdf(offers, { title: 'Offers Report', generatedAt: new Date() });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=offers-report.pdf');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * POST /api/offers/export-excel
 * Export filtered offers to Excel
 */
router.post('/export-excel', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { client_id, company_id, status, offer_id } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const filters: any = {};
    if (client_id) filters.client_id = client_id;
    if (company_id) filters.company_id = company_id;
    if (status) filters.status = status;

    let offers: any[];
    if (offer_id) {
      const one = await offerService.getOfferById(String(offer_id));
      offers = one ? [one] : [];
    } else {
      offers = await offerService.getOffers(filters);
    }
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        offers = offers.filter(o => o.client_id && visibleClientIds.includes(o.client_id));
      }
    }
    const buffer = (excelService as any).generateOffersExcel(offers);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=offers-report.xlsx');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ─── CRUD ────────────────────────────────────────────────────────────────────

/**
 * POST /api/offers
 * Create a new offer
 */
router.post('/', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { client_id, company_id, project_id, visit_id, company_visit_id, offer_date, valid_until, status, currency, notes, title, show_total } = req.body;
    const created_by_user_id = (req.user as any).id;

    const offer = await offerService.createOffer({
      client_id: client_id || undefined,
      company_id: company_id || undefined,
      project_id: project_id || undefined,
      visit_id: visit_id || undefined,
      company_visit_id: company_visit_id || undefined,
      offer_date: offer_date ? new Date(offer_date) : new Date(),
      valid_until: valid_until ? new Date(valid_until) : undefined,
      status,
      currency,
      notes,
      title: cleanTitle(title),
      show_total: cleanShowTotal(show_total),
      created_by_user_id,
    });

    if (offer?.project_id) await projectService.recalcValue(offer.project_id);

    res.status(201).json({ success: true, data: offer });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/offers
 * List offers with optional filters
 */
router.get('/', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const { client_id, company_id, status, visit_id, project_id, company_visit_id } = req.query;

    let offers = await offerService.getOffers({
      client_id: client_id as string,
      company_id: company_id as string,
      status: status as string,
      visit_id: visit_id as string,
      project_id: project_id as string,
      company_visit_id: company_visit_id as string,
    });

    // Non-admin users see only offers for their visible clients
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        offers = offers.filter(o => o.client_id && visibleClientIds.includes(o.client_id));
      }
    }

    res.json({ success: true, data: offers });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/offers/:id
 * Get offer by id
 */
router.get('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const offer = await offerService.getOfferById(req.params.id);
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }
    res.json({ success: true, data: offer });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * PUT /api/offers/:id
 * Update offer
 */
router.put('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const offer = await offerService.getOfferById(req.params.id);
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    const updateData: any = {};
    const fields = ['client_id', 'company_id', 'project_id', 'visit_id', 'company_visit_id', 'status', 'currency', 'notes'];
    fields.forEach(f => {
      if (req.body[f] !== undefined) updateData[f] = req.body[f];
    });
    if (req.body.title !== undefined) updateData.title = cleanTitle(req.body.title);
    if (req.body.show_total !== undefined) updateData.show_total = cleanShowTotal(req.body.show_total);
    if (req.body.offer_date) updateData.offer_date = new Date(req.body.offer_date);
    if (req.body.valid_until) updateData.valid_until = new Date(req.body.valid_until);

    const oldProjectId = offer.project_id;
    const updated = await offerService.updateOffer(req.params.id, updateData);
    // Marked as sent by hand: keep a copy of what was sent, unless one was just recorded
    if (updateData.status === 'sent' && offer.status !== 'sent') {
      const [last] = await AppDataSource.query(
        `SELECT sent_at FROM offer_versions WHERE offer_id::text = $1 ORDER BY version_number DESC LIMIT 1`, [offer.id]);
      if (!last || Date.now() - new Date(last.sent_at).getTime() > 60 * 1000) {
        await saveVersion(offer.id, req.user, 'altro', 'Stato impostato su Inviata');
      }
    }
    // Recalc both the previously-linked and newly-linked project values
    if (oldProjectId) await projectService.recalcValue(oldProjectId);
    if (updated?.project_id && updated.project_id !== oldProjectId) await projectService.recalcValue(updated.project_id);
    res.json({ success: true, data: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * DELETE /api/offers/:id
 * Delete offer
 */
router.delete('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const offer = await offerService.getOfferById(req.params.id);
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }
    const linkedProjectId = offer.project_id;
    await offerService.deleteOffer(req.params.id);
    if (linkedProjectId) await projectService.recalcValue(linkedProjectId);
    res.json({ success: true, message: 'Offer deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ─── Items ───────────────────────────────────────────────────────────────────

/**
 * POST /api/offers/:id/items
 * Add item to offer
 */
router.post('/:id/items', authMiddleware, async (req: Request, res: Response) => {
  try {
    const offer = await offerService.getOfferById(req.params.id);
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    const {
      serie, articolo, finitura, formato, spessore_mm,
      prezzo_unitario, unita_misura, quantita, total_amount,
      data, tipo_offerta, promozionale, numero_progetto,
      progetto_nome, fase_progetto, sviluppo_progetto,
      project_id, consegna_prevista, note,
      promo_name, promo_from, promo_to, article_id
    } = req.body;

    const computedTotal = (Number(prezzo_unitario) || 0) * (Number(quantita) || 0);
    const kind = offerPriceType(tipo_offerta, promozionale);

    const item = await offerService.addItem(req.params.id, {
      serie, articolo, finitura, formato, spessore_mm,
      prezzo_unitario, unita_misura, quantita,
      total_amount: total_amount != null ? total_amount : computedTotal,
      data: data ? new Date(data) : undefined,
      ...kind, numero_progetto,
      progetto_nome, fase_progetto, sviluppo_progetto,
      project_id,
      consegna_prevista: consegna_prevista ? new Date(consegna_prevista) : undefined,
      note,
      promo_name: kind.promozionale ? (promo_name || null) : null,
      promo_from: kind.promozionale && promo_from ? promo_from : null,
      promo_to: kind.promozionale && promo_to ? promo_to : null,
      article_id: article_id || null,
    });

    await offerService.recalculateTotal(req.params.id);
    await recalcLinkedProject(req.params.id);

    res.status(201).json({ success: true, data: item });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * PUT /api/offers/:id/items/:itemId
 * Update item
 */
router.put('/:id/items/:itemId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const updateData: any = {};
    const fields = [
      'serie', 'articolo', 'finitura', 'formato', 'spessore_mm',
      'prezzo_unitario', 'unita_misura', 'quantita', 'total_amount',
      'tipo_offerta', 'promozionale', 'numero_progetto',
      'progetto_nome', 'fase_progetto', 'sviluppo_progetto',
      'project_id', 'note', 'promo_name', 'promo_from', 'promo_to', 'article_id'
    ];
    fields.forEach(f => {
      if (req.body[f] !== undefined) updateData[f] = req.body[f];
    });
    for (const f of ['promo_from', 'promo_to', 'article_id', 'promo_name']) {
      if (updateData[f] === '') updateData[f] = null;
    }
    if (req.body.tipo_offerta !== undefined) {
      if (!isPriceType(req.body.tipo_offerta)) return res.status(400).json({ success: false, error: 'Tipo di prezzo non valido' });
      Object.assign(updateData, offerPriceType(req.body.tipo_offerta, req.body.tipo_offerta === 'retail' ? req.body.promozionale : false));
    }
    if (updateData.promozionale === false) Object.assign(updateData, { promo_name: null, promo_from: null, promo_to: null });
    if (req.body.data) updateData.data = new Date(req.body.data);
    if (req.body.consegna_prevista) updateData.consegna_prevista = new Date(req.body.consegna_prevista);

    // Recompute total_amount from price * quantity when either changes
    if (req.body.prezzo_unitario !== undefined || req.body.quantita !== undefined) {
      const existing = await offerService.getItem(req.params.itemId);
      const price = req.body.prezzo_unitario !== undefined ? Number(req.body.prezzo_unitario) : Number(existing?.prezzo_unitario || 0);
      const qty = req.body.quantita !== undefined ? Number(req.body.quantita) : Number(existing?.quantita || 0);
      updateData.total_amount = (price || 0) * (qty || 0);
    }

    await offerService.updateItem(req.params.itemId, updateData);
    await offerService.recalculateTotal(req.params.id);
    await recalcLinkedProject(req.params.id);

    res.json({ success: true, message: 'Item updated' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * DELETE /api/offers/:id/items/:itemId
 * Delete item
 */
router.delete('/:id/items/:itemId', authMiddleware, async (req: Request, res: Response) => {
  try {
    await offerService.deleteItem(req.params.itemId);
    await offerService.recalculateTotal(req.params.id);
    await recalcLinkedProject(req.params.id);
    res.json({ success: true, message: 'Item deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ─── Offer Attachments ───────────────────────────────────────────────────────

/**
 * POST /api/offers/:id/attachments
 * Upload attachment to an offer
 */
router.post('/:id/attachments', authMiddleware, upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file provided' });
    }

    const offer = await offerService.getOfferById(id);
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    const userId = (req.user as any).id;
    const filename = req.file.originalname;
    const fileBuffer = req.file.buffer;
    const fileSize = req.file.size;
    const contentType = req.file.mimetype;

    const s3Key = `offer-attachments/${uuidv4()}.${filename.split('.').pop()}`;

    const s3Client = new S3Client({
      region: process.env.AWS_REGION || 'eu-north-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    await s3Client.send(new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket',
      Key: s3Key,
      Body: fileBuffer,
      ContentType: contentType,
    }));

    const attachment = await offerService.addAttachment(id, {
      filename,
      file_size: fileSize,
      s3_key: s3Key,
      uploaded_by_user_id: userId,
    });

    res.json({
      success: true,
      data: {
        id: attachment.id,
        filename: attachment.filename,
        file_size: attachment.file_size,
        created_at: attachment.created_at,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/offers/:id/attachments/:attachmentId/download
 * Get presigned download URL for offer attachment
 */
router.get('/:id/attachments/:attachmentId/download', authMiddleware, async (req: Request, res: Response) => {
  try {
    const attachment = await offerService.getAttachment(req.params.attachmentId);
    if (!attachment) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }

    const downloadUrl = await s3Service.getDownloadUrl(attachment.s3_key);
    res.json({ success: true, data: { url: downloadUrl, filename: attachment.filename } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * DELETE /api/offers/:id/attachments/:attachmentId
 * Delete offer attachment
 */
router.delete('/:id/attachments/:attachmentId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const attachment = await offerService.getAttachment(req.params.attachmentId);
    if (attachment) {
      await s3Service.deleteFile(attachment.s3_key);
    }
    await offerService.deleteAttachment(req.params.attachmentId);
    res.json({ success: true, message: 'Attachment deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ─── Item Attachments ────────────────────────────────────────────────────────

/**
 * POST /api/offers/:id/items/:itemId/attachments
 * Upload attachment to an offer item
 */
router.post('/:id/items/:itemId/attachments', authMiddleware, upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { itemId } = req.params;
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file provided' });
    }

    const userId = (req.user as any).id;
    const filename = req.file.originalname;
    const fileBuffer = req.file.buffer;
    const fileSize = req.file.size;
    const contentType = req.file.mimetype;

    const s3Key = `offer-item-attachments/${uuidv4()}.${filename.split('.').pop()}`;

    const s3Client = new S3Client({
      region: process.env.AWS_REGION || 'eu-north-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    await s3Client.send(new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket',
      Key: s3Key,
      Body: fileBuffer,
      ContentType: contentType,
    }));

    const attachment = await offerService.addItemAttachment(itemId, {
      filename,
      file_size: fileSize,
      s3_key: s3Key,
      uploaded_by_user_id: userId,
    });

    res.json({
      success: true,
      data: {
        id: attachment.id,
        filename: attachment.filename,
        file_size: attachment.file_size,
        created_at: attachment.created_at,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/offers/:id/items/:itemId/attachments/:attachmentId/download
 * Get presigned download URL for item attachment
 */
router.get('/:id/items/:itemId/attachments/:attachmentId/download', authMiddleware, async (req: Request, res: Response) => {
  try {
    const attachment = await offerService.getItemAttachment(req.params.attachmentId);
    if (!attachment) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }

    const downloadUrl = await s3Service.getDownloadUrl(attachment.s3_key);
    res.json({ success: true, data: { url: downloadUrl, filename: attachment.filename } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * DELETE /api/offers/:id/items/:itemId/attachments/:attachmentId
 * Delete item attachment
 */
router.delete('/:id/items/:itemId/attachments/:attachmentId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const attachment = await offerService.getItemAttachment(req.params.attachmentId);
    if (attachment) {
      await s3Service.deleteFile(attachment.s3_key);
    }
    await offerService.deleteItemAttachment(req.params.attachmentId);
    res.json({ success: true, message: 'Item attachment deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ---- Sent versions -------------------------------------------------------
const VERSION_CHANNELS = ['email', 'pdf', 'altro'];
const dayOf = (d: any) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);

/** Frozen copy of the offer as it is now: header, rows and article state. */
function offerSnapshot(o: any) {
  return {
    client: o.client?.name || null, company: o.company?.name || null,
    project: o.project ? [o.project.project_code, o.project.project_name].filter(Boolean).join(' · ') : null,
    offer_date: dayOf(o.offer_date), valid_until: dayOf(o.valid_until), status: o.status,
    title: o.title || null, currency: o.currency || 'EUR', notes: o.notes || null, total_amount: Number(o.total_amount) || 0,
    show_total: o.show_total ?? null,
    items: [...(o.items || [])]
      .sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((i: any) => ({
        id: i.id, serie: i.serie, articolo: i.articolo, finitura: i.finitura, formato: i.formato,
        spessore_mm: i.spessore_mm != null ? Number(i.spessore_mm) : null,
        prezzo_unitario: i.prezzo_unitario != null ? Number(i.prezzo_unitario) : null,
        unita_misura: i.unita_misura, quantita: i.quantita != null ? Number(i.quantita) : null,
        total_amount: i.total_amount != null ? Number(i.total_amount) : null,
        tipo_offerta: i.tipo_offerta, promozionale: !!i.promozionale, promo_name: i.promo_name || null,
        promo_from: dayOf(i.promo_from), promo_to: dayOf(i.promo_to),
        article_code: i.article?.code || null, lifecycle_status: i.article?.lifecycle_status || null,
        elimination_year: i.article?.elimination_year || null,
        consegna_prevista: dayOf(i.consegna_prevista), note: i.note || null,
      })),
  };
}

async function saveVersion(offerId: string, user: any, channel: string, note: string | null) {
  const offer = await offerService.getOfferById(offerId);
  if (!offer) throw new Error('Offer not found');
  const [{ next }] = await AppDataSource.query(
    `SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM offer_versions WHERE offer_id::text = $1`, [offerId]);
  const [row] = await AppDataSource.query(
    `INSERT INTO offer_versions (offer_id, version_number, channel, note, snapshot, sent_by_user_id, sent_by_name)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
     RETURNING id::text, version_number, channel, note, sent_by_name, sent_at`,
    [offerId, Number(next), channel, note, JSON.stringify(offerSnapshot(offer)), user?.id || null, user?.name || user?.email || null]);
  return row;
}

/**
 * GET /api/offers/:id/versions
 * The versions sent, newest first, each with its frozen copy
 */
router.get('/:id/versions', authMiddleware, async (req: Request, res: Response) => {
  try {
    const offer = await offerService.getOfferById(req.params.id);
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    if (!(await canAccessClient(req, offer.client_id))) return deny(res);
    const rows = await AppDataSource.query(
      `SELECT id::text, version_number, channel, note, snapshot, sent_by_name, sent_at
         FROM offer_versions WHERE offer_id::text = $1 ORDER BY version_number DESC`, [req.params.id]);
    res.json({ success: true, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * POST /api/offers/:id/versions { channel, note }
 * Records that the offer was sent as it is now; a draft becomes "sent"
 */
router.post('/:id/versions', authMiddleware, async (req: Request, res: Response) => {
  try {
    const offer = await offerService.getOfferById(req.params.id);
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    if (!(await canAccessClient(req, offer.client_id))) return deny(res);
    const channel = String(req.body?.channel || 'email');
    if (!VERSION_CHANNELS.includes(channel)) return res.status(400).json({ success: false, error: 'Canale non valido' });
    const note = req.body?.note ? String(req.body.note).slice(0, 2000) : null;
    if (offer.status === 'draft') await offerService.updateOffer(offer.id, { status: 'sent' });
    const version = await saveVersion(offer.id, req.user, channel, note);
    res.status(201).json({ success: true, data: version });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

export default router;
