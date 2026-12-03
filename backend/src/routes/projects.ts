import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { Project } from '../entities/Project';
import { Client } from '../entities/Client';
import { In } from 'typeorm';
import { ApiResponse } from '../types';
import { PermissionService } from '../services/PermissionService';
import { PdfService } from '../services/PdfService';
import { ExcelService } from '../services/ExcelService';
import { ProjectService } from '../services/ProjectService';
import { ProjectCodeService } from '../services/ProjectCodeService';
import { S3Service } from '../services/S3Service';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { MAX_UPLOAD_BYTES } from '../config/uploads';

const router = Router();
router.use(authMiddleware);

const repo = () => AppDataSource.getRepository(Project);
const permissionService = new PermissionService();
const pdfService = new PdfService();
const excelService = new ExcelService();
const projectService = new ProjectService();
const projectCodeService = new ProjectCodeService();
const s3Service = new S3Service();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });

// GET project stats (MUST be before /:id to avoid conflict)
router.get('/stats/summary', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    let baseQb = repo().createQueryBuilder('p');

    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        if (visibleClientIds.length > 0) {
          baseQb = baseQb.andWhere('p.client_id IN (:...visibleClientIds)', { visibleClientIds });
        } else {
          return res.json({ success: true, data: { total: 0, active: 0, completed: 0, total_value: 0, total_shipped: 0 } });
        }
      }
    }

    const total = await baseQb.clone().getCount();
    const active = await baseQb.clone().andWhere('p.status = :s', { s: 'ATTIVO' }).getCount();
    const completed = await baseQb.clone().andWhere('p.status = :s', { s: 'COMPLETATO' }).getCount();

    const valueResult = await baseQb.clone()
      .select('SUM(p.project_value)', 'total_value')
      .addSelect('SUM(p.total_value_shipped)', 'total_shipped')
      .andWhere('p.status = :status', { status: 'ATTIVO' })
      .getRawOne();

    const response: ApiResponse<any> = {
      success: true,
      data: {
        total,
        active,
        completed,
        total_value: parseFloat(valueResult?.total_value || '0'),
        total_shipped: parseFloat(valueResult?.total_shipped || '0'),
      }
    };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.post('/export-pdf', async (req: Request, res: Response) => {
  try {
    const { supplier_id, client_id, country, status } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    let qb = repo().createQueryBuilder('p')
      .leftJoinAndSelect('p.supplier', 'supplier')
      .leftJoinAndSelect('p.client', 'client')
      .orderBy('p.project_number', 'DESC');
    if (supplier_id) qb = qb.andWhere('p.supplier_id = :supplier_id', { supplier_id });
    if (client_id) qb = qb.andWhere('p.client_id = :client_id', { client_id });
    if (country) qb = qb.andWhere('p.country = :country', { country });
    if (status) qb = qb.andWhere('p.status = :status', { status });
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        if (visibleClientIds.length > 0) {
          qb = qb.andWhere('p.client_id IN (:...visibleClientIds)', { visibleClientIds });
        } else {
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', 'attachment; filename=projects-report.pdf');
          const buffer = await pdfService.generateProjectsPdf([], { title: 'Projects Report', generatedAt: new Date() });
          return res.send(buffer);
        }
      }
    }
    const projects = await qb.getMany();
    const buffer = await pdfService.generateProjectsPdf(projects, { title: 'Projects Report', generatedAt: new Date() });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=projects-report.pdf');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.post('/export-excel', async (req: Request, res: Response) => {
  try {
    const { supplier_id, client_id, country, status } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    let qb = repo().createQueryBuilder('p')
      .leftJoinAndSelect('p.supplier', 'supplier')
      .leftJoinAndSelect('p.client', 'client')
      .orderBy('p.project_number', 'DESC');
    if (supplier_id) qb = qb.andWhere('p.supplier_id = :supplier_id', { supplier_id });
    if (client_id) qb = qb.andWhere('p.client_id = :client_id', { client_id });
    if (country) qb = qb.andWhere('p.country = :country', { country });
    if (status) qb = qb.andWhere('p.status = :status', { status });
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        if (visibleClientIds.length > 0) {
          qb = qb.andWhere('p.client_id IN (:...visibleClientIds)', { visibleClientIds });
        } else {
          res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          res.setHeader('Content-Disposition', 'attachment; filename=projects-report.xlsx');
          const buffer = excelService.generateProjectsExcel([]);
          return res.send(buffer);
        }
      }
    }
    const projects = await qb.getMany();
    const buffer = excelService.generateProjectsExcel(projects);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=projects-report.xlsx');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// GET all projects (with filters + permission-based visibility)
router.get('/', async (req: Request, res: Response) => {
  try {
    const { supplier_id, client_id, country, status, project_type, search, developer_client_id, architect_client_id } = req.query;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    let qb = repo().createQueryBuilder('p')
      .leftJoinAndSelect('p.supplier', 'supplier')
      .leftJoinAndSelect('p.client', 'client')
      .leftJoinAndSelect('p.developer_client', 'developer_client')
      .leftJoinAndSelect('p.architect_clients', 'architect_clients')
      .orderBy('p.project_number', 'DESC');

    // Permission-based filtering: admin/master_admin/manager see all, sales_rep only sees permitted clients
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        if (visibleClientIds.length > 0) {
          qb = qb.andWhere('p.client_id IN (:...visibleClientIds)', { visibleClientIds });
        } else {
          const response: ApiResponse<any> = { success: true, data: [] };
          return res.json(response);
        }
      }
    }

    if (supplier_id) qb = qb.andWhere('p.supplier_id = :supplier_id', { supplier_id });
    if (client_id) qb = qb.andWhere('p.client_id = :client_id', { client_id });
    if (developer_client_id) qb = qb.andWhere('p.developer_client_id = :developer_client_id', { developer_client_id });
    if (architect_client_id) qb = qb.andWhere('EXISTS (SELECT 1 FROM project_architect_clients pac WHERE pac.project_id = p.id AND pac.client_id = :architect_client_id)', { architect_client_id });
    if (country) qb = qb.andWhere('p.country = :country', { country });
    if (status) qb = qb.andWhere('p.status = :status', { status });
    if (project_type) qb = qb.andWhere('p.project_type = :project_type', { project_type });
    if (search) {
      qb = qb.andWhere(
        '(LOWER(p.project_name) LIKE LOWER(:search) OR LOWER(p.project_code) LIKE LOWER(:search) OR LOWER(p.company_registration_code) LIKE LOWER(:search) OR LOWER(p.architect_designer) LIKE LOWER(:search) OR LOWER(p.developer) LIKE LOWER(:search) OR LOWER(p.contractor) LIKE LOWER(:search) OR LOWER(p.item) LIKE LOWER(:search) OR LOWER(CAST(p.provisional_items AS text)) LIKE LOWER(:search))',
        { search: `%${search}%` }
      );
    }

    const projects = await qb.getMany();
    const response: ApiResponse<any> = { success: true, data: projects };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// GET single project (with permission check)
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    const project = await repo().findOne({
      where: { id: req.params.id },
      relations: ['supplier', 'client', 'developer_client', 'architect_clients'],
    });
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    // Permission check for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*') && project.client_id && !visibleClientIds.includes(project.client_id)) {
        return res.status(403).json({ success: false, error: 'Access denied' });
      }
    }

    const response: ApiResponse<any> = { success: true, data: project };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/** Cleans the provisional products and mirrors them on item/quantity (search, exports). */
function normalizeProvisional(body: any) {
  if (!body || !('provisional_items' in body)) return;
  const rows = Array.isArray(body.provisional_items) ? body.provisional_items : [];
  const clean = rows
    .map((r: any) => ({ item: String(r?.item ?? '').trim(), quantity: String(r?.quantity ?? '').trim() }))
    .filter((r: any) => r.item || r.quantity);
  body.provisional_items = clean.length ? clean : null;
  body.item = clean.map((r: any) => r.item).filter(Boolean).join('; ') || null;
  body.quantity = clean.map((r: any) => r.quantity).filter(Boolean).join('; ') || null;
}

// POST create project
router.post('/', async (req: Request, res: Response) => {
  try {
    const userRole = (req.user as any)?.role;
    if (!['admin', 'master_admin', 'manager'].includes(userRole)) {
      return res.status(403).json({ success: false, error: 'Only admin/manager can create projects' });
    }

    // Auto-assign project_number
    const lastProject = await repo().createQueryBuilder('p')
      .orderBy('p.project_number', 'DESC')
      .getOne();
    const nextNumber = (lastProject?.project_number || 0) + 1;

    // project_code is always generated here, never taken from the request
    const { architect_client_ids, project_code: _ignoredCode, ...bodyData } = req.body;
    normalizeProvisional(bodyData);
    const projectData = { ...bodyData, project_number: nextNumber };
    const project = new Project();
    Object.assign(project, projectData);
    const saved = await repo().save(project);

    // Update architect_clients relation
    if (architect_client_ids !== undefined) {
      const clientRepo = AppDataSource.getRepository(Client);
      const archClients = architect_client_ids.length > 0
        ? await clientRepo.findBy({ id: In(architect_client_ids) })
        : [];
      saved.architect_clients = archClients;
      await repo().save(saved);
    }

    // The code is given last: saving the in-memory entity above would write its
    // empty project_code back over a code assigned earlier
    await projectCodeService.ensureCode(saved.id);

    // Reload with relations
    const result = await repo().findOne({ where: { id: (saved as any).id }, relations: ['supplier', 'client', 'developer_client', 'architect_clients'] });
    const response: ApiResponse<any> = { success: true, data: result };
    res.status(201).json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// PUT update project
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const userRole = (req.user as any)?.role;
    if (!['admin', 'master_admin', 'manager'].includes(userRole)) {
      return res.status(403).json({ success: false, error: 'Only admin/manager can update projects' });
    }

    const { architect_client_ids, ...updateBody } = req.body;
    normalizeProvisional(updateBody);
    if ('project_code' in updateBody) {
      // Manual change of the project code (the UI asks twice before sending it)
      const current = await repo().findOne({ where: { id: req.params.id } });
      if (!current) return res.status(404).json({ success: false, error: 'Project not found' });
      if (updateBody.project_code === current.project_code) delete updateBody.project_code;
      else updateBody.project_code = await projectCodeService.validateManualCode(req.params.id, updateBody.project_code);
    }
    await repo().update(req.params.id, updateBody);
    // Projects without a code (e.g. no supplier until now) get one as soon as possible
    await projectCodeService.ensureCode(req.params.id);

    // Update architect_clients relation if provided
    if (architect_client_ids !== undefined) {
      const projectToUpdate = await repo().findOne({ where: { id: req.params.id }, relations: ['architect_clients'] });
      if (projectToUpdate) {
        const clientRepo = AppDataSource.getRepository(Client);
        projectToUpdate.architect_clients = architect_client_ids.length > 0
          ? await clientRepo.findBy({ id: In(architect_client_ids) })
          : [];
        await repo().save(projectToUpdate);
      }
    }

    // If the project value is set to auto (not manual), recompute it from linked offers
    if (req.body.project_value_manual === false || req.body.project_value_manual === 'false') {
      await projectService.recalcValue(req.params.id);
    }

    const result = await repo().findOne({ where: { id: req.params.id }, relations: ['supplier', 'client', 'developer_client', 'architect_clients'] });
    const response: ApiResponse<any> = { success: true, data: result };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// DELETE project
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userRole = (req.user as any)?.role;
    if (!['admin', 'master_admin'].includes(userRole)) {
      return res.status(403).json({ success: false, error: 'Only admin can delete projects' });
    }

    await repo().delete(req.params.id);
    const response: ApiResponse<any> = { success: true, message: 'Project deleted' };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// ─── Project value: offers total ───────────────────────────────────────────

/**
 * GET /api/projects/:id/offers-total
 * Returns the sum of the project's linked offers' totals + recalculates if auto.
 */
router.get('/:id/offers-total', async (req: Request, res: Response) => {
  try {
    await projectService.recalcValue(req.params.id);
    const total = await projectService.getOffersTotal(req.params.id);
    res.json({ success: true, data: { offers_total: total } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/projects/:id/articles
 * Articles and prices of the project: invoice lines linked to it (Amministrazione › Fatturato)
 * and offer lines linked to it (directly, or through their offer). Newest first.
 */
router.get('/:id/articles', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const project = await repo().findOne({ where: { id: req.params.id } });
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*') && project.client_id && !visibleClientIds.includes(project.client_id)) {
        return res.status(403).json({ success: false, error: 'Access denied' });
      }
    }
    const id = req.params.id;
    const day = (d: any) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);
    const n = (v: any) => (v === null || v === undefined || v === '' ? null : Number(v));

    const invoiceRows: any[] = await AppDataSource.query(
      `SELECT li.id::text AS id, inv.id::text AS invoice_id, inv.invoice_number, inv.invoice_date AS date,
              c.name AS company_name, cl.name AS client_name, li.article_id::text AS article_id, li.article_code,
              COALESCE(NULLIF(a.description, ''), li.description) AS description, li.unit, li.quantity, li.unit_price, li.line_total,
              COALESCE(a.list_price, li.list_price) AS list_price,
              COALESCE(li.price_type, inv.price_type, 'da_verificare') AS price_type, li.promo_name
         FROM invoice_line_items li
         JOIN invoices inv ON inv.id = li.invoice_id
         LEFT JOIN companies c ON c.id::text = inv.company_id::text
         LEFT JOIN clients cl ON cl.id::text = inv.client_id::text
         LEFT JOIN articles a ON a.id = li.article_id
        WHERE li.project_id::text = $1
        ORDER BY inv.invoice_date DESC, inv.invoice_number DESC, li.line_number`, [id]);

    const offerRows: any[] = await AppDataSource.query(
      `SELECT oi.id::text AS id, o.id::text AS offer_id, o.offer_date, o.status, oi.data, c.name AS company_name, cl.name AS client_name,
              oi.article_id::text AS article_id, a.article_code, oi.serie, oi.articolo, oi.finitura, oi.formato, oi.spessore_mm,
              oi.unita_misura AS unit, oi.quantita AS quantity, oi.prezzo_unitario AS price, oi.total_amount, oi.tipo_offerta, oi.promozionale,
              oi.promo_name, a.list_price
         FROM offer_items oi
         JOIN offers o ON o.id = oi.offer_id
         LEFT JOIN companies c ON c.id::text = o.company_id::text
         LEFT JOIN clients cl ON cl.id::text = o.client_id::text
         LEFT JOIN articles a ON a.id = oi.article_id
        WHERE oi.project_id::text = $1 OR (oi.project_id IS NULL AND o.project_id::text = $1)
        ORDER BY COALESCE(oi.data, o.offer_date) DESC, o.created_at DESC`, [id]);

    const invoices = invoiceRows.map(r => {
      const qty = n(r.quantity) || 0;
      const total = n(r.line_total);
      return {
        source: 'invoice', id: r.id, invoice_id: r.invoice_id, invoice_number: r.invoice_number, date: day(r.date),
        company_name: r.company_name, client_name: r.client_name, article_id: r.article_id, article_code: r.article_code,
        description: r.description, unit: r.unit, quantity: qty,
        price: qty > 0 && total && total > 0 ? total / qty : n(r.unit_price), total,
        list_price: n(r.list_price), price_type: r.price_type, promo_name: r.promo_name,
      };
    });
    const offers = offerRows.map(r => ({
      source: 'offer', id: r.id, offer_id: r.offer_id, offer_status: r.status, date: day(r.data || r.offer_date),
      company_name: r.company_name, client_name: r.client_name, article_id: r.article_id, article_code: r.article_code,
      description: [r.serie, r.articolo, r.finitura, r.formato, r.spessore_mm ? `${Number(r.spessore_mm)} mm` : null].filter(Boolean).join(' · '),
      unit: r.unit, quantity: n(r.quantity), price: n(r.price), total: n(r.total_amount), list_price: n(r.list_price),
      price_type: r.promozionale ? 'promozionale' : (r.tipo_offerta || 'da_verificare'), promo_name: r.promo_name,
    }));
    res.json({ success: true, data: { invoices, offers } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ─── Project Attachments ─────────────────────────────────────────────────────

router.post('/:id/attachments', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file provided' });
    }

    const project = await repo().findOne({ where: { id } });
    if (!project) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const userId = (req.user as any).id;
    const filename = req.file.originalname;
    const s3Key = `project-attachments/${uuidv4()}.${filename.split('.').pop()}`;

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
      Body: req.file.buffer,
      ContentType: req.file.mimetype,
    }));

    const attachment = await projectService.addAttachment(id, {
      filename,
      file_size: req.file.size,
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

router.get('/:id/attachments', async (req: Request, res: Response) => {
  try {
    const attachments = await projectService.getAttachments(req.params.id);
    res.json({ success: true, data: attachments });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.get('/:id/attachments/:attachmentId/download', async (req: Request, res: Response) => {
  try {
    const attachment = await projectService.getAttachment(req.params.attachmentId);
    if (!attachment) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }
    const url = await s3Service.getDownloadUrl(attachment.s3_key);
    res.json({ success: true, data: { url, filename: attachment.filename } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:id/attachments/:attachmentId', async (req: Request, res: Response) => {
  try {
    const attachment = await projectService.getAttachment(req.params.attachmentId);
    if (attachment) {
      await s3Service.deleteFile(attachment.s3_key);
    }
    await projectService.deleteAttachment(req.params.attachmentId);
    res.json({ success: true, message: 'Attachment deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ─── Project Movements ───────────────────────────────────────────────────────

router.get('/:id/movements', async (req: Request, res: Response) => {
  try {
    const movements = await projectService.getMovements(req.params.id);
    res.json({ success: true, data: movements });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.post('/:id/movements', async (req: Request, res: Response) => {
  try {
    const { date, action } = req.body;
    if (!date || !action) {
      return res.status(400).json({ success: false, error: 'date and action are required' });
    }
    const movement = await projectService.addMovement(req.params.id, {
      date: new Date(date),
      action,
      created_by_user_id: (req.user as any).id,
    });
    res.status(201).json({ success: true, data: movement });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.put('/:id/movements/:movementId', async (req: Request, res: Response) => {
  try {
    const updateData: any = {};
    if (req.body.date) updateData.date = new Date(req.body.date);
    if (req.body.action !== undefined) updateData.action = req.body.action;
    await projectService.updateMovement(req.params.movementId, updateData);
    res.json({ success: true, message: 'Movement updated' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:id/movements/:movementId', async (req: Request, res: Response) => {
  try {
    await projectService.deleteMovement(req.params.movementId);
    res.json({ success: true, message: 'Movement deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ─── Project Movement Attachments ────────────────────────────────────────────

router.post('/:id/movements/:movementId/attachments', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { movementId } = req.params;
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file provided' });
    }

    const userId = (req.user as any).id;
    const filename = req.file.originalname;
    const s3Key = `project-movement-attachments/${uuidv4()}.${filename.split('.').pop()}`;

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
      Body: req.file.buffer,
      ContentType: req.file.mimetype,
    }));

    const attachment = await projectService.addMovementAttachment(movementId, {
      filename,
      file_size: req.file.size,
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

router.get('/:id/movements/:movementId/attachments/:attachmentId/download', async (req: Request, res: Response) => {
  try {
    const attachment = await projectService.getMovementAttachment(req.params.attachmentId);
    if (!attachment) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }
    const url = await s3Service.getDownloadUrl(attachment.s3_key);
    res.json({ success: true, data: { url, filename: attachment.filename } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:id/movements/:movementId/attachments/:attachmentId', async (req: Request, res: Response) => {
  try {
    const attachment = await projectService.getMovementAttachment(req.params.attachmentId);
    if (attachment) {
      await s3Service.deleteFile(attachment.s3_key);
    }
    await projectService.deleteMovementAttachment(req.params.attachmentId);
    res.json({ success: true, message: 'Movement attachment deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

export default router;
