import { Router, Request, Response } from 'express';
import { OfferService } from '../services/OfferService';
import { S3Service } from '../services/S3Service';
import { PdfService } from '../services/PdfService';
import { ExcelService } from '../services/ExcelService';
import { PermissionService } from '../services/PermissionService';
import { ProjectService } from '../services/ProjectService';
import { authMiddleware } from '../middleware/auth';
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

// ─── Export endpoints (must be before /:id routes) ───────────────────────────

/**
 * POST /api/offers/export-pdf
 * Export filtered offers to PDF
 */
router.post('/export-pdf', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { client_id, company_id, status } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const filters: any = {};
    if (client_id) filters.client_id = client_id;
    if (company_id) filters.company_id = company_id;
    if (status) filters.status = status;

    let offers = await offerService.getOffers(filters);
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
    const { client_id, company_id, status } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const filters: any = {};
    if (client_id) filters.client_id = client_id;
    if (company_id) filters.company_id = company_id;
    if (status) filters.status = status;

    let offers = await offerService.getOffers(filters);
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
    const { client_id, company_id, project_id, visit_id, company_visit_id, offer_date, valid_until, status, currency, notes } = req.body;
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
    if (req.body.offer_date) updateData.offer_date = new Date(req.body.offer_date);
    if (req.body.valid_until) updateData.valid_until = new Date(req.body.valid_until);

    const oldProjectId = offer.project_id;
    const updated = await offerService.updateOffer(req.params.id, updateData);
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

    const item = await offerService.addItem(req.params.id, {
      serie, articolo, finitura, formato, spessore_mm,
      prezzo_unitario, unita_misura, quantita,
      total_amount: total_amount != null ? total_amount : computedTotal,
      data: data ? new Date(data) : undefined,
      tipo_offerta, promozionale, numero_progetto,
      progetto_nome, fase_progetto, sviluppo_progetto,
      project_id,
      consegna_prevista: consegna_prevista ? new Date(consegna_prevista) : undefined,
      note,
      promo_name: promozionale ? (promo_name || null) : null,
      promo_from: promozionale && promo_from ? promo_from : null,
      promo_to: promozionale && promo_to ? promo_to : null,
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
    if (req.body.promozionale === false) Object.assign(updateData, { promo_name: null, promo_from: null, promo_to: null });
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

export default router;
