import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { VisitService } from '../services/VisitService';
import { PermissionService } from '../services/PermissionService';
import { S3Service } from '../services/S3Service';
import { PdfService } from '../services/PdfService';
import { ExcelService } from '../services/ExcelService';
import { OrderService } from '../services/OrderService';
import { MicrosoftGraphService } from '../services/MicrosoftGraphService';
import { authMiddleware } from '../middleware/auth';
import { checkVisitPermission } from '../middleware/permissionMiddleware';
import { ApiResponse, CreateVisitRequest, CreateVisitReportRequest } from '../types';
import { AppDataSource } from '../config/database';
import { User } from '../entities/User';
import { VisitReport } from '../entities/VisitReport';
import { isPrivileged, canAccessClient, deny } from '../utils/access';
import { MAX_UPLOAD_BYTES } from '../config/uploads';
import { contentDisposition, inlineContentType } from '../utils/attachmentLink';

const router = Router();
const visitService = new VisitService();
const permissionService = new PermissionService();
const s3Service = new S3Service();
const pdfService = new PdfService();
const excelService = new ExcelService();
const orderService = new OrderService();
const msGraph = new MicrosoftGraphService();

// Helper function to generate S3 presigned URL
async function generateS3Url(s3Key: string, filename: string, forceDownload: boolean = false) {
  const { GetObjectCommand, S3Client } = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

  const s3Client = new S3Client({
    region: process.env.AWS_REGION || 'eu-north-1',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    },
  });

  const s3Command = new GetObjectCommand({
    Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket',
    Key: s3Key,
    // Preview: ask the browser to display the file (PDFs and images open in the
    // tab instead of being saved). Download: always save it.
    ResponseContentDisposition: contentDisposition(filename, forceDownload),
    ...(!forceDownload && inlineContentType(filename) ? { ResponseContentType: inlineContentType(filename) } : {}),
  });

  return await getSignedUrl(s3Client, s3Command, { expiresIn: 3600 });
}

router.use(authMiddleware);

// Every route with a visit id checks that the user may see that visit's client.
async function checkVisitAccess(req: Request, res: Response, next: NextFunction, visitId: string) {
  try {
    if (isPrivileged(req)) return next();
    const visit = await visitService.getVisitById(visitId);
    if (!visit) return res.status(404).json({ success: false, error: 'Visit not found' });
    if (!(await canAccessClient(req, visit.client_id))) return deny(res, 'Access denied to this visit');
    next();
  } catch (error) {
    next(error);
  }
}
router.param('id', checkVisitAccess);
router.param('visitId', checkVisitAccess);

/**
 * Report attachments: returns a short-lived signed link (JSON), only to
 * signed-in users who can see the visit. "preview" opens in the browser,
 * "download" forces a download.
 */
async function reportAttachmentLink(req: Request, res: Response, forceDownload: boolean) {
  try {
    const attachment = await visitService.getAttachment(req.params.attachmentId);
    if (!attachment || attachment.visit_report_id !== req.params.reportId) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }
    const report = await AppDataSource.getRepository(VisitReport).findOne({ where: { id: req.params.reportId } });
    if (!report || report.visit_id !== req.params.visitId) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }
    const url = await generateS3Url(attachment.s3_key, attachment.filename, forceDownload);
    res.json({ success: true, data: { url, filename: attachment.filename } });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
}
router.get('/:visitId/reports/:reportId/attachments/:attachmentId/preview', (req, res) => reportAttachmentLink(req, res, false));
router.get('/:visitId/reports/:reportId/attachments/:attachmentId/download', (req, res) => reportAttachmentLink(req, res, true));

router.post('/', async (req: Request, res: Response) => {
  try {
    const data: CreateVisitRequest = req.body;
    if (!(await canAccessClient(req, (data as any).client_id))) return deny(res, 'Access denied to this client');
    const visit = await visitService.createVisit(req.user!.id, data);
    const response: ApiResponse<any> = { success: true, data: visit };
    res.status(201).json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.post('/export-excel', async (req: Request, res: Response) => {
  try {
    const { clientId, userId, startDate, endDate, status, visitIds, companyIds, companyId } = req.body;
    const effectiveCompanyIds = companyIds || (companyId ? [companyId] : null);
    const filters: any = {};
    if (clientId) filters.client_id = clientId;
    if (userId) filters.user_id = userId;
    if (status) filters.status = status;
    let visits = await visitService.getVisits(filters);
    if (startDate) visits = visits.filter((v: any) => new Date(v.visit_date) >= new Date(startDate));
    if (endDate) visits = visits.filter((v: any) => new Date(v.visit_date) <= new Date(endDate));
    // If specific visit IDs are provided (row-level selection), restrict to those
    if (Array.isArray(visitIds) && visitIds.length > 0) {
      const idSet = new Set(visitIds);
      visits = visits.filter((v: any) => idSet.has(v.id));
    }
    // Company (supplier) filter: trim each visit's reports to the selected company,
    // applied even with row selection so other suppliers' reports don't leak in.
    if (effectiveCompanyIds && (Array.isArray(effectiveCompanyIds) ? effectiveCompanyIds.length > 0 : effectiveCompanyIds)) {
      const companyIdArray = Array.isArray(effectiveCompanyIds) ? effectiveCompanyIds : [effectiveCompanyIds];
      visits = visits.map((v: any) => ({
        ...v,
        reports: v.reports?.filter((r: any) => companyIdArray.includes(r.company_id)) || [],
      })) as any;
      visits = visits.filter((v: any) => v.reports && v.reports.length > 0);
    }
    const buffer = excelService.generateVisitsExcel(visits);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=visits-report.xlsx');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    const filters = {
      client_id: req.query.client_id as string,
      user_id: req.query.user_id as string,
      status: req.query.status as string,
      trip_id: req.query.trip_id as string,
    };

    let visits = await visitService.getVisits(filters);

    // Filter visits for sales_rep, admin/manager sees all
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);

      // If no access to '*' (all), filter for only assigned clients
      if (!visibleClientIds.includes('*')) {
        visits = visits.filter(visit => visibleClientIds.includes(visit.client_id));
      }
    }

    const response: ApiResponse<any> = { success: true, data: visits };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// More specific routes BEFORE generic :id routes
router.get('/:id/can-delete', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const visitId = req.params.id;

    // Check access permission to visit
    const visit = await visitService.getVisitById(visitId);
    if (!visit) {
      return res.status(404).json({ success: false, error: 'Visit not found' });
    }

    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*') && !visibleClientIds.includes(visit.client_id)) {
        return res.status(403).json({ success: false, error: 'Access denied to this visit' });
      }
    }

    const result = await visitService.canDeleteVisit(visitId);
    const response: ApiResponse<any> = { success: true, data: result };
    res.json(response);
  } catch (error) {
    res.status(404).json({ success: false, error: (error as Error).message });
  }
});

// Generic :id routes AFTER specific routes
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    const visit = await visitService.getVisitById(req.params.id);
    if (!visit) return res.status(404).json({ success: false, error: 'Visit not found' });

    // Check access permission
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*') && !visibleClientIds.includes(visit.client_id)) {
        return res.status(403).json({ success: false, error: 'Access denied to this visit' });
      }
    }

    const response: ApiResponse<any> = { success: true, data: visit };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    const visit = await visitService.getVisitById(req.params.id);
    if (!visit) return res.status(404).json({ success: false, error: 'Visit not found' });

    // Check access permission
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*') && !visibleClientIds.includes(visit.client_id)) {
        return res.status(403).json({ success: false, error: 'Access denied to this visit' });
      }
    }

    await visitService.deleteVisit(req.params.id);
    const response: ApiResponse<any> = { success: true, message: 'Visit deleted' };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// Update visit (status, preparation, etc.)
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const visit = await visitService.getVisitById(req.params.id);
    if (!visit) return res.status(404).json({ success: false, error: 'Visit not found' });

    const { status, preparation, participants, visit_date, meeting_type, trip_id, project_id } = req.body;
    const updateData: any = {};
    if (trip_id !== undefined) updateData.trip_id = trip_id || null;
    if (project_id !== undefined) updateData.project_id = project_id || null;

    if (status !== undefined) updateData.status = status;
    if (preparation !== undefined) updateData.preparation = preparation || null;
    if (participants !== undefined) updateData.participants = participants || null;
    if (visit_date) updateData.visit_date = new Date(visit_date);
    if (meeting_type !== undefined) updateData.meeting_type = meeting_type;

    const updated = await visitService.updateVisit(req.params.id, updateData);
    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('Error updating visit:', error);
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.post('/:visitId/reports', async (req: Request, res: Response) => {
  try {
    const data: CreateVisitReportRequest = req.body;
    const report = await visitService.addReport(req.params.visitId, data);
    const response: ApiResponse<any> = { success: true, data: report };
    res.status(201).json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.put('/:visitId/reports/:reportId', async (req: Request, res: Response) => {
  try {
    const data: Partial<CreateVisitReportRequest> = req.body;
    const report = await visitService.updateReport(req.params.reportId, data);
    const response: ApiResponse<any> = { success: true, data: report };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:visitId/reports/:reportId', async (req: Request, res: Response) => {
  try {
    await visitService.deleteReport(req.params.reportId);
    const response: ApiResponse<any> = { success: true, message: 'Report deleted' };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// Toggle delivery status del report (consegnato al cliente / non consegnato).
// Body: { delivered: boolean }. Setta delivered_at a now() o null.
router.patch('/:visitId/reports/:reportId/delivery', async (req: Request, res: Response) => {
  try {
    const { delivered } = req.body as { delivered: boolean };
    const report = await visitService.setReportDelivery(req.params.reportId, delivered);
    const response: ApiResponse<any> = { success: true, data: report };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });

router.post('/:visitId/reports/:reportId/upload', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file provided' });
    }

    const filename = req.file.originalname;
    const fileBuffer = req.file.buffer;
    const fileSize = req.file.size;
    const contentType = req.file.mimetype;

    console.log(`[UPLOAD] Uploading file: ${filename} (${fileSize} bytes, ${contentType})`);

    // Upload directly to S3
    const { v4: uuidv4 } = require('uuid');
    const s3Key = `uploads/${uuidv4()}.${filename.split('.').pop()}`;

    const { PutObjectCommand, S3Client } = require('@aws-sdk/client-s3');
    const s3Client = new S3Client({
      region: process.env.AWS_REGION || 'eu-north-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    const s3Command = new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket',
      Key: s3Key,
      Body: fileBuffer,
      ContentType: contentType,
    });

    await s3Client.send(s3Command);
    console.log(`[UPLOAD] File uploaded to S3: ${s3Key}`);

    // Save attachment metadata AFTER successful S3 upload
    const attachment = await visitService.addAttachment(
      req.params.reportId,
      req.user!.id,
      filename,
      fileSize,
      s3Key
    );

    const response: ApiResponse<any> = {
      success: true,
      data: {
        attachmentId: attachment.id,
        filename: attachment.filename,
        file_size: attachment.file_size,
      },
    };
    res.json(response);
  } catch (error) {
    console.error(`[UPLOAD ERROR] ${(error as Error).message}`);
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:visitId/reports/:reportId/attachments/:attachmentId', async (req: Request, res: Response) => {
  try {
    const attachment = await visitService.getAttachment(req.params.attachmentId);
    if (attachment) {
      await s3Service.deleteFile(attachment.s3_key);
    }
    await visitService.deleteAttachment(req.params.attachmentId);
    const response: ApiResponse<any> = { success: true, message: 'Attachment deleted' };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// --- Visit Direct Attachments ---

router.post('/:visitId/attachments', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { visitId } = req.params;
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file provided' });
    }

    const visit = await visitService.getVisitById(visitId);
    if (!visit) {
      return res.status(404).json({ success: false, error: 'Visit not found' });
    }

    const userId = req.user!.id;
    const filename = req.file.originalname;
    const fileBuffer = req.file.buffer;
    const fileSize = req.file.size;
    const contentType = req.file.mimetype;

    const { v4: uuidv4 } = require('uuid');
    const s3Key = `visit-direct-attachments/${uuidv4()}.${filename.split('.').pop()}`;

    const { PutObjectCommand, S3Client } = require('@aws-sdk/client-s3');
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

    const attachment = await visitService.addDirectAttachment(visitId, userId, filename, fileSize, s3Key);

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
    console.error('[UPLOAD ERROR] Visit direct attachment:', error);
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.get('/:visitId/attachments', async (req: Request, res: Response) => {
  try {
    const attachments = await visitService.getDirectAttachments(req.params.visitId);
    res.json({ success: true, data: attachments });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.get('/:visitId/attachments/:attachmentId/download', async (req: Request, res: Response) => {
  try {
    const attachment = await visitService.getDirectAttachment(req.params.attachmentId);
    if (!attachment) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }
    const downloadUrl = await s3Service.getDownloadUrl(attachment.s3_key);
    res.json({ success: true, data: { url: downloadUrl, filename: attachment.filename } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:visitId/attachments/:attachmentId', async (req: Request, res: Response) => {
  try {
    const attachment = await visitService.getDirectAttachment(req.params.attachmentId);
    if (attachment) {
      await s3Service.deleteFile(attachment.s3_key);
    }
    await visitService.deleteDirectAttachment(req.params.attachmentId);
    res.json({ success: true, message: 'Attachment deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// PDF Export endpoints
router.get('/:id/export-pdf', async (req: Request, res: Response) => {
  try {
    const visit = await visitService.getVisitById(req.params.id);
    if (!visit) {
      return res.status(404).json({ success: false, error: 'Visita non trovata' });
    }

    const pdfBuffer = await pdfService.generateVisitPdf(visit);
    res.contentType('application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="visita-${visit.id}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// Advanced PDF export with filters
router.post('/export-pdf', async (req: Request, res: Response) => {
  try {
    const authUserId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const { startDate, endDate, clientId, companyIds, companyId, userId, visitIds } = req.body;
    const effectiveCompanyIds = companyIds || (companyId ? [companyId] : null);

    // Get visits based on filters
    let visits = await visitService.getVisits({
      client_id: clientId,
      user_id: userId,
    });

    // Filter visits by permissions (if not admin/manager)
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(authUserId);
      if (!visibleClientIds.includes('*')) {
        visits = visits.filter(v => visibleClientIds.includes(v.client_id));
      }
    }

    // If specific visit IDs are provided (row-level selection from Reports page),
    // use ONLY those IDs so deselected rows don't sneak back. Otherwise apply the
    // date filter. The company filter below is ALWAYS applied (see next block).
    if (Array.isArray(visitIds) && visitIds.length > 0) {
      const idSet = new Set(visitIds);
      visits = visits.filter(v => idSet.has(v.id));
    } else if (startDate || endDate) {
      const start = startDate ? new Date(startDate) : new Date('1900-01-01');
      const end = endDate ? new Date(endDate) : new Date('2099-12-31');
      visits = visits.filter(
        v => new Date(v.visit_date) >= start && new Date(v.visit_date) <= end
      );
    }

    // Company (supplier) filter: trim each visit's reports to the selected
    // company. This must run even when visitIds are selected, otherwise a
    // selected visit would be exported with ALL its reports (including reports
    // of other suppliers) instead of just the filtered company's report.
    if (effectiveCompanyIds && (Array.isArray(effectiveCompanyIds) ? effectiveCompanyIds.length > 0 : effectiveCompanyIds)) {
      const companyIdArray = Array.isArray(effectiveCompanyIds) ? effectiveCompanyIds : [effectiveCompanyIds];
      visits = visits.map(v => ({
        ...v,
        reports: v.reports?.filter(r => companyIdArray.includes(r.company_id)) || [],
      })) as any;
      visits = visits.filter(v => v.reports && v.reports.length > 0);
    }

    if (visits.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Nessuna visita trovata con i filtri specificati',
      });
    }

    // Load orders for all visits in one batch query
    const ordersMap = await orderService.getOrdersByVisitIds(visits.map(v => v.id));

    // Combined report: each visit rendered like its single-visit report, so
    // section attachments (images, PDFs, file links) and orders are embedded.
    const hasCompanyFilter = !!(effectiveCompanyIds && (Array.isArray(effectiveCompanyIds) ? effectiveCompanyIds.length > 0 : effectiveCompanyIds));
    const pdfBuffer = await pdfService.generateVisitsCombinedEmailPdf(visits, ordersMap, {
      includeDirectAtts: !hasCompanyFilter,
    });

    res.contentType('application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="report-visite-${new Date().getTime()}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// Outlook draft from MULTIPLE selected visits (Reports page).
// Builds the same combined PDF as /export-pdf and attaches it to a new draft.
// POST /visits/outlook-draft-multi   body: { visitIds?, companyId?, companyIds?, startDate?, endDate?, clientId?, userId?, subject?, body?, to? }
router.post('/outlook-draft-multi', async (req: Request, res: Response) => {
  try {
    const authUserId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    const user = await AppDataSource.getRepository(User).findOne({ where: { id: authUserId } });
    if (!user) return res.status(404).json({ success: false, error: 'Utente non trovato' });
    if (!(await msGraph.isConnected(user.id))) {
      return res.status(409).json({ success: false, error: 'OUTLOOK_NOT_CONNECTED' });
    }

    const { startDate, endDate, clientId, companyIds, companyId, userId, visitIds } = req.body;
    const effectiveCompanyIds = companyIds || (companyId ? [companyId] : null);

    let visits = await visitService.getVisits({ client_id: clientId, user_id: userId });

    // Permission filter (non-admin)
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(authUserId);
      if (!visibleClientIds.includes('*')) {
        visits = visits.filter(v => visibleClientIds.includes(v.client_id));
      }
    }

    // Row selection takes precedence; otherwise date filter.
    if (Array.isArray(visitIds) && visitIds.length > 0) {
      const idSet = new Set(visitIds);
      visits = visits.filter(v => idSet.has(v.id));
    } else if (startDate || endDate) {
      const start = startDate ? new Date(startDate) : new Date('1900-01-01');
      const end = endDate ? new Date(endDate) : new Date('2099-12-31');
      visits = visits.filter(v => new Date(v.visit_date) >= start && new Date(v.visit_date) <= end);
    }

    // Company filter: trim reports to the selected supplier (always applied).
    const hasCompanyFilter = !!(effectiveCompanyIds && (Array.isArray(effectiveCompanyIds) ? effectiveCompanyIds.length > 0 : effectiveCompanyIds));
    if (hasCompanyFilter) {
      const companyIdArray = Array.isArray(effectiveCompanyIds) ? effectiveCompanyIds : [effectiveCompanyIds];
      visits = visits.map(v => ({
        ...v,
        reports: v.reports?.filter(r => companyIdArray.includes(r.company_id)) || [],
      })) as any;
      visits = visits.filter(v => v.reports && v.reports.length > 0);
    }

    if (visits.length === 0) {
      return res.status(404).json({ success: false, error: 'Nessuna visita trovata con i filtri specificati' });
    }

    const ordersMap = await orderService.getOrdersByVisitIds(visits.map(v => v.id));
    const pdfBuffer = await pdfService.generateVisitsCombinedEmailPdf(visits, ordersMap, {
      includeDirectAtts: !hasCompanyFilter,
    });

    const count = visits.length;
    const subject = (typeof req.body.subject === 'string' && req.body.subject.trim())
      || (count === 1
        ? `Report "${visits[0].client?.name || 'Cliente'}"`
        : `Report visite (${count})`);
    const body = (typeof req.body.body === 'string' && req.body.body)
      || 'Buongiorno,\n\nin allegato i report in oggetto.\n\nCordiali saluti,\nStefano';
    const filename = `${subject.replace(/[/\\:*?<>|]/g, '')}.pdf`;
    const to = Array.isArray(req.body.to) ? req.body.to.filter((x: any) => typeof x === 'string') : undefined;

    const draft = await msGraph.createDraftWithPdf(user, { subject, body, filename, pdf: pdfBuffer, to });
    res.json({ success: true, data: { webLink: draft.webLink, count } });
  } catch (error) {
    console.error('outlook-draft-multi error:', error);
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// Email PDF for a single visit (full visit or a single section)
// GET /visits/:id/email-pdf?reportId=<optional>
router.get('/:id/email-pdf', async (req: Request, res: Response) => {
  try {
    const visit = await visitService.getVisitById(req.params.id);
    if (!visit) {
      return res.status(404).json({ success: false, error: 'Visita non trovata' });
    }

    const reportId = typeof req.query.reportId === 'string' && req.query.reportId.length > 0
      ? req.query.reportId
      : undefined;

    if (reportId && !(visit.reports || []).some(r => r.id === reportId)) {
      return res.status(404).json({ success: false, error: 'Sezione non trovata in questa visita' });
    }

    const orders = await orderService.getOrdersByVisit(visit.id);

    const pdfBuffer = await pdfService.generateVisitEmailPdf(visit, orders, { reportId });

    const clientSlug = (visit.client?.name || 'visita')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'visita';
    const suffix = reportId ? `-sezione-${reportId.substring(0, 8)}` : '';
    const filename = `email-${clientSlug}${suffix}-${new Date().getTime()}.pdf`;

    res.contentType('application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (error) {
    console.error('email-pdf error:', error);
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// Crea una BOZZA in Outlook con il PDF report già allegato (via Microsoft Graph).
// POST /visits/:id/outlook-draft   body: { reportId?, subject?, body?, to? }
router.post('/:id/outlook-draft', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const user = await AppDataSource.getRepository(User).findOne({ where: { id: userId } });
    if (!user) return res.status(404).json({ success: false, error: 'Utente non trovato' });
    if (!(await msGraph.isConnected(user.id))) {
      return res.status(409).json({ success: false, error: 'OUTLOOK_NOT_CONNECTED' });
    }

    const visit = await visitService.getVisitById(req.params.id);
    if (!visit) return res.status(404).json({ success: false, error: 'Visita non trovata' });

    const reportId = typeof req.body.reportId === 'string' && req.body.reportId.length > 0
      ? req.body.reportId
      : undefined;
    if (reportId && !(visit.reports || []).some(r => r.id === reportId)) {
      return res.status(404).json({ success: false, error: 'Sezione non trovata in questa visita' });
    }

    const orders = await orderService.getOrdersByVisit(visit.id);
    const pdfBuffer = await pdfService.generateVisitEmailPdf(visit, orders, { reportId });

    const clientName = visit.client?.name || 'Cliente';
    const visitDateISO = new Date(visit.visit_date).toISOString().slice(0, 10);
    const subject = (typeof req.body.subject === 'string' && req.body.subject.trim())
      || `${visitDateISO} Report "${clientName}"`;
    const body = (typeof req.body.body === 'string' && req.body.body)
      || 'Buongiorno,\n\nin allegato il report in oggetto.\n\nCordiali saluti,\nStefano';
    const filename = `${subject.replace(/[/\\:*?<>|]/g, '')}.pdf`;
    const to = Array.isArray(req.body.to) ? req.body.to.filter((x: any) => typeof x === 'string') : undefined;

    const draft = await msGraph.createDraftWithPdf(user, { subject, body, filename, pdf: pdfBuffer, to });
    res.json({ success: true, data: { webLink: draft.webLink } });
  } catch (error) {
    console.error('outlook-draft error:', error);
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

export default router;
