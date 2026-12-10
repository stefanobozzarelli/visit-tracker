import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import Anthropic from '@anthropic-ai/sdk';
import { ClientService } from '../services/ClientService';
import { PermissionService } from '../services/PermissionService';
import { CompanyService } from '../services/CompanyService';
import { S3Service } from '../services/S3Service';
import { PdfService } from '../services/PdfService';
import { ExcelService } from '../services/ExcelService';
import { authMiddleware } from '../middleware/auth';
import { checkVisitPermission } from '../middleware/permissionMiddleware';
import { ApiResponse, CreateClientRequest, CreateContactRequest } from '../types';
import { MAX_UPLOAD_BYTES } from '../config/uploads';
import { AppDataSource } from '../config/database';
import { ClientContact } from '../entities/ClientContact';
import { isPrivileged, canAccessClient, deny } from '../utils/access';

const router = Router();
const clientService = new ClientService();
const permissionService = new PermissionService();
const companyService = new CompanyService();
const s3Service = new S3Service();
const pdfService = new PdfService();
const excelService = new ExcelService();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });

router.use(authMiddleware);

// Every route that names a client or a contact checks the user may see that client.
async function checkClientAccess(req: Request, res: Response, next: NextFunction, clientId: string) {
  try {
    if (await canAccessClient(req, clientId)) return next();
    return deny(res, 'Access denied to this client');
  } catch (error) {
    next(error);
  }
}
router.param('id', checkClientAccess);
router.param('clientId', checkClientAccess);

router.param('contactId', async (req: Request, res: Response, next: NextFunction, contactId: string) => {
  try {
    if (isPrivileged(req)) return next();
    const contact = await AppDataSource.getRepository(ClientContact).findOne({ where: { id: contactId }, select: ['id', 'client_id'] as any });
    if (!contact) return res.status(404).json({ success: false, error: 'Contact not found' });
    if (req.params.clientId && contact.client_id !== req.params.clientId) {
      return res.status(404).json({ success: false, error: 'Contact not found' });
    }
    if (!(await canAccessClient(req, contact.client_id))) return deny(res, 'Access denied to this client');
    next();
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const data: CreateClientRequest = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    // Create the client
    const client = await clientService.createClient(data);

    // Set client-company associations if provided
    let companyIds: string[] = (req.body as any).company_ids || [];
    const privileged = userRole === 'admin' || userRole === 'manager' || userRole === 'master_admin';
    if (!privileged) {
      const userAreas = await permissionService.getUserAreas(userId);
      const userCompanyIds = userAreas.companies.map(c => c.id);
      // Non-admin: validate they only flag their own companies
      const invalid = companyIds.filter(id => !userCompanyIds.includes(id));
      if (invalid.length > 0) {
        await clientService.deleteClient(client.id);
        return res.status(403).json({ success: false, error: 'You can only assign companies from your areas' });
      }
      // No supplier chosen and the user has only one: link it, so colleagues of that supplier see the client too
      if (companyIds.length === 0 && userCompanyIds.length === 1) companyIds = userCompanyIds;
    }
    if (companyIds.length > 0) {
      await permissionService.setClientCompanies(client.id, companyIds);
    }

    // Whoever creates a client always sees it (an explicit grant, visible and removable
    // in the admin permissions page), even if its supplier or country is outside their areas.
    if (!privileged && userId) {
      await permissionService.addOverride(userId, client.id, 'grant', userId);
    }

    // Reload client with associations
    const fullClient = await clientService.getClientById(client.id);
    const response: ApiResponse<any> = { success: true, data: fullClient };
    res.status(201).json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.post('/export-pdf', async (req: Request, res: Response) => {
  try {
    const { country, role } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    let clients = await clientService.getClients();
    if (country) clients = clients.filter((c: any) => c.country === country);
    if (role) clients = clients.filter((c: any) => c.role === role);
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        clients = clients.filter(c => visibleClientIds.includes(c.id));
      }
    }
    const buffer = await pdfService.generateClientsPdf(clients, { title: 'Clients Report', generatedAt: new Date() });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=clients-report.pdf');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.post('/export-excel', async (req: Request, res: Response) => {
  try {
    const { country, role } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    let clients = await clientService.getClients();
    if (country) clients = clients.filter((c: any) => c.country === country);
    if (role) clients = clients.filter((c: any) => c.role === role);
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);
      if (!visibleClientIds.includes('*')) {
        clients = clients.filter(c => visibleClientIds.includes(c.id));
      }
    }
    const buffer = excelService.generateClientsExcel(clients);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=clients-report.xlsx');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    let allClients = await clientService.getClients();

    // Filtra clienti per sales_rep, master_admin/admin/manager vede tutti
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      const visibleClientIds = await permissionService.getVisibleClients(userId);

      // If no access to '*' (all), filter for only assigned clients
      if (!visibleClientIds.includes('*')) {
        allClients = allClients.filter(client => visibleClientIds.includes(client.id));
      }
    }

    const response: ApiResponse<any> = { success: true, data: allClients };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.get('/:id', checkVisitPermission, async (req: Request, res: Response) => {
  try {
    const client = await clientService.getClientById(req.params.id);
    if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
    const response: ApiResponse<any> = { success: true, data: client };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.put('/:id', checkVisitPermission, async (req: Request, res: Response) => {
  try {
    const data: Partial<CreateClientRequest> = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    // Work out the client-company associations first, so a refused change saves nothing
    const requestedIds: string[] | undefined = (req.body as any).company_ids;
    let companyIds: string[] | undefined = requestedIds ? Array.from(new Set(requestedIds)) : undefined;
    if (companyIds !== undefined && userRole !== 'admin' && userRole !== 'manager' && userRole !== 'master_admin') {
      // Non-admin: they manage only the suppliers of their own areas. Suppliers of the client
      // outside their areas (followed by colleagues) are not theirs to add or remove: keep them as they are.
      const userAreas = await permissionService.getUserAreas(userId);
      const userCompanyIds = userAreas.companies.map(c => c.id);
      const currentIds = (await permissionService.getClientCompanies(req.params.id)).map(cc => cc.company_id);
      const added = companyIds.filter(id => !currentIds.includes(id));
      if (added.some(id => !userCompanyIds.includes(id))) {
        return res.status(403).json({ success: false, error: 'You can only assign companies from your areas' });
      }
      const othersKept = currentIds.filter(id => !userCompanyIds.includes(id));
      companyIds = Array.from(new Set([...companyIds.filter(id => userCompanyIds.includes(id)), ...othersKept]));
    }

    await clientService.updateClient(req.params.id, data);
    if (companyIds !== undefined) {
      await permissionService.setClientCompanies(req.params.id, companyIds);
    }

    const fullClient = await clientService.getClientById(req.params.id);
    const response: ApiResponse<any> = { success: true, data: fullClient };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// POST /clients/:fromId/merge-into/:toId
// Sposta tutti i dati dal cliente "from" al cliente "to", poi elimina "from"
router.post('/:fromId/merge-into/:toId', async (req: Request, res: Response) => {
  try {
    const userRole = (req.user as any)?.role;
    if (userRole !== 'admin' && userRole !== 'manager' && userRole !== 'master_admin') {
      return res.status(403).json({ success: false, error: 'Only administrators can merge clients' });
    }

    const { fromId, toId } = req.params;
    if (fromId === toId) return res.status(400).json({ success: false, error: 'Cannot merge a client with itself' });

    const { AppDataSource } = await import('../config/database');
    const fromClient = await clientService.getClientById(fromId);
    const toClient   = await clientService.getClientById(toId);
    if (!fromClient) return res.status(404).json({ success: false, error: 'Source client not found' });
    if (!toClient)   return res.status(404).json({ success: false, error: 'Target client not found' });

    const results: Record<string, number> = {};

    // Tabelle con client_id semplice — UPDATE diretto
    const simpleTables = [
      'visits', 'projects', 'claims', 'customer_orders',
      'invoices', 'offers', 'opportunities', 'showrooms',
      'todo_items', 'commission_rates', 'sub_agent_commission_rates',
    ];
    for (const table of simpleTables) {
      const r = await AppDataSource.query(
        `UPDATE ${table} SET client_id = $1 WHERE client_id = $2`,
        [toId, fromId]
      );
      const count = r?.rowCount ?? r?.affectedRows ?? 0;
      if (count > 0) results[table] = count;
    }

    // client_contacts — sposta i contatti
    const contactsR = await AppDataSource.query(
      `UPDATE client_contacts SET client_id = $1 WHERE client_id = $2`,
      [toId, fromId]
    );
    const contactsCount = contactsR?.rowCount ?? contactsR?.affectedRows ?? 0;
    if (contactsCount > 0) results['client_contacts'] = contactsCount;

    // client_companies — sposta solo le associazioni non già presenti nel target (evita violazione UNIQUE)
    const existing = await AppDataSource.query(
      `SELECT company_id FROM client_companies WHERE client_id = $1`, [toId]
    );
    const existingIds = new Set(existing.map((r: any) => r.company_id));
    const toMove = await AppDataSource.query(
      `SELECT company_id FROM client_companies WHERE client_id = $1`, [fromId]
    );
    let movedCompanies = 0;
    for (const row of toMove) {
      if (!existingIds.has(row.company_id)) {
        await AppDataSource.query(
          `UPDATE client_companies SET client_id = $1 WHERE client_id = $2 AND company_id = $3`,
          [toId, fromId, row.company_id]
        );
        movedCompanies++;
      } else {
        await AppDataSource.query(
          `DELETE FROM client_companies WHERE client_id = $1 AND company_id = $2`,
          [fromId, row.company_id]
        );
      }
    }
    if (movedCompanies > 0) results['client_companies'] = movedCompanies;

    // user_permissions — sposta le permission non già esistenti nel target
    const existingPerms = await AppDataSource.query(
      `SELECT user_id, company_id FROM user_permissions WHERE client_id = $1`, [toId]
    );
    const existingPermKeys = new Set(existingPerms.map((r: any) => `${r.user_id}:${r.company_id}`));
    const fromPerms = await AppDataSource.query(
      `SELECT user_id, company_id FROM user_permissions WHERE client_id = $1`, [fromId]
    );
    let movedPerms = 0;
    for (const row of fromPerms) {
      const key = `${row.user_id}:${row.company_id}`;
      if (!existingPermKeys.has(key)) {
        await AppDataSource.query(
          `UPDATE user_permissions SET client_id = $1 WHERE client_id = $2 AND user_id = $3 AND company_id = $4`,
          [toId, fromId, row.user_id, row.company_id]
        );
        movedPerms++;
      } else {
        await AppDataSource.query(
          `DELETE FROM user_permissions WHERE client_id = $1 AND user_id = $2 AND company_id = $3`,
          [fromId, row.user_id, row.company_id]
        );
      }
    }
    if (movedPerms > 0) results['user_permissions'] = movedPerms;

    // Elimina il cliente sorgente
    await clientService.deleteClient(fromId);

    res.json({
      success: true,
      message: `Merged "${fromClient.name}" into "${toClient.name}" and deleted source`,
      moved: results,
      from: { id: fromId, name: fromClient.name },
      to:   { id: toId,   name: toClient.name },
    });
  } catch (error) {
    console.error('Error merging clients:', error);
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ---- Referral relationships ----
// GET /clients/:id/referrals — returns all relationships where this client appears (as from OR to)
router.get('/:id/referrals', async (req: Request, res: Response) => {
  try {
    const { AppDataSource } = await import('../config/database');
    const rows = await AppDataSource.query(`
      SELECT cr.id, cr.from_client_id, cr.to_client_id, cr.relationship_type, cr.notes, cr.created_at,
             fc.name AS from_name, fc.role AS from_role,
             tc.name AS to_name,   tc.role AS to_role
      FROM client_relationships cr
      JOIN clients fc ON fc.id = cr.from_client_id
      JOIN clients tc ON tc.id = cr.to_client_id
      WHERE cr.from_client_id = $1 OR cr.to_client_id = $1
      ORDER BY cr.created_at DESC
    `, [req.params.id]);
    res.json({ success: true, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// POST /clients/:id/referrals — link this client to another { linkedClientId, notes }
// direction: :id = "from", linkedClientId = "to"  (can be reversed if needed)
router.post('/:id/referrals', async (req: Request, res: Response) => {
  try {
    const { linkedClientId, notes, reverse } = req.body;
    if (!linkedClientId) return res.status(400).json({ success: false, error: 'linkedClientId required' });
    const fromId = reverse ? linkedClientId : req.params.id;
    const toId   = reverse ? req.params.id   : linkedClientId;
    const { AppDataSource } = await import('../config/database');
    const existing = await AppDataSource.query(
      `SELECT id FROM client_relationships WHERE (from_client_id = $1 AND to_client_id = $2) OR (from_client_id = $2 AND to_client_id = $1)`,
      [fromId, toId]
    );
    if (existing.length > 0) return res.status(409).json({ success: false, error: 'Relationship already exists' });
    const [row] = await AppDataSource.query(
      `INSERT INTO client_relationships (from_client_id, to_client_id, relationship_type, notes) VALUES ($1, $2, 'referral', $3) RETURNING *`,
      [fromId, toId, notes || null]
    );
    res.status(201).json({ success: true, data: row });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// DELETE /clients/:id/referrals/:relId — remove a relationship
router.delete('/:id/referrals/:relId', async (req: Request, res: Response) => {
  try {
    const { AppDataSource } = await import('../config/database');
    await AppDataSource.query(
      `DELETE FROM client_relationships WHERE id = $1 AND (from_client_id = $2 OR to_client_id = $2)`,
      [req.params.relId, req.params.id]
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:id', checkVisitPermission, async (req: Request, res: Response) => {
  try {
    const userRole = (req.user as any)?.role;

    // Only admin/manager/master_admin can delete clients
    if (userRole !== 'admin' && userRole !== 'manager' && userRole !== 'master_admin') {
      return res.status(403).json({ success: false, error: 'Only administrators can delete clients' });
    }

    // First delete permissions associated with the client
    await permissionService.deletePermissionsByClientId(req.params.id);

    // Then delete the client
    await clientService.deleteClient(req.params.id);
    const response: ApiResponse<any> = { success: true, message: 'Client deleted' };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.post('/:id/contacts', async (req: Request, res: Response) => {
  try {
    const data: CreateContactRequest = req.body;
    const contact = await clientService.addContact(req.params.id, data);
    const response: ApiResponse<any> = { success: true, data: contact };
    res.status(201).json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.get('/:id/contacts', async (req: Request, res: Response) => {
  try {
    const contacts = await clientService.getClientContacts(req.params.id);
    const response: ApiResponse<any> = { success: true, data: contacts };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.put('/contacts/:contactId', async (req: Request, res: Response) => {
  try {
    const contact = await clientService.updateContact(req.params.contactId, req.body);
    const response: ApiResponse<any> = { success: true, data: contact };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/contacts/:contactId', async (req: Request, res: Response) => {
  try {
    await clientService.deleteContact(req.params.contactId);
    const response: ApiResponse<any> = { success: true, message: 'Contact deleted' };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// Business card upload (side = 'front' | 'back', default 'front')
router.post('/:clientId/contacts/:contactId/business-card', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { contactId } = req.params;
    const side = (req.query.side === 'back' || req.body?.side === 'back') ? 'back' : 'front';
    const file = req.file;
    if (!file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' });
    }

    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return res.status(400).json({ success: false, error: 'Only image files and PDFs are accepted' });
    }

    const s3Key = `business-cards/${contactId}/${side}-${Date.now()}-${file.originalname}`;
    await s3Service.uploadFile(s3Key, file.buffer, file.mimetype);

    const update = side === 'back'
      ? {
          business_card_back_filename: file.originalname,
          business_card_back_s3_key: s3Key,
          business_card_back_file_size: file.size,
        }
      : {
          business_card_filename: file.originalname,
          business_card_s3_key: s3Key,
          business_card_file_size: file.size,
        };

    const contact = await clientService.updateContact(contactId, update as any);

    const response: ApiResponse<any> = { success: true, data: contact };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// OCR del biglietto da visita (fronte): estrae i campi del contatto via Claude.
// Non richiede un contatto già esistente — serve a precompilare il form.
router.post('/contacts/ocr-business-card', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' });
    }
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ success: false, error: 'ANTHROPIC_API_KEY non configurata' });
    }

    const base64 = file.buffer.toString('base64');
    let contentBlock: any;
    if (file.mimetype === 'application/pdf') {
      contentBlock = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
    } else if (['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'].includes(file.mimetype)) {
      const imageType = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
      contentBlock = { type: 'image', source: { type: 'base64', media_type: imageType, data: base64 } };
    } else {
      return res.status(400).json({ success: false, error: `Tipo file non supportato: ${file.mimetype}` });
    }

    const prompt = `You are a business card data extractor. Analyze this business card image and extract the contact details.
Return ONLY a JSON object — no explanation, no markdown, no code fences — in exactly this structure:
{
  "name": "full person name or empty string",
  "role": "job title / role or empty string",
  "email": "email address or empty string",
  "phone": "primary phone number (keep + and digits) or empty string",
  "wechat": "WeChat ID or empty string",
  "notes": "company name and any other useful info (address, website) or empty string"
}
Rules:
- name: the person's name, not the company.
- If there are multiple phones, pick the mobile/primary one for "phone".
- Put the COMPANY NAME and address/website into "notes".
- Leave a field as "" if not present. Do not invent data.
- Return valid JSON only.`;

    const MODELS = ['claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5'];
    const client = new Anthropic({ apiKey });
    let response: any = null;
    let lastError: any = null;
    for (const model of MODELS) {
      try {
        response = await client.messages.create({
          model,
          max_tokens: 16000,
          messages: [{ role: 'user', content: [contentBlock, { type: 'text', text: prompt }] }],
        });
        break;
      } catch (modelErr: any) {
        lastError = modelErr;
        if (modelErr?.status === 404 || modelErr?.error?.error?.type === 'not_found_error') continue;
        throw modelErr;
      }
    }
    if (!response) throw lastError;

    const textBlock = response.content.find((b: any) => b.type === 'text');
    const text = textBlock ? textBlock.text.trim() : '';
    const cleaned = text.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return res.status(500).json({ success: false, error: 'OCR: risposta non valida' });
    }
    const parsed = JSON.parse(jsonMatch[0]);
    const fields = {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      role: typeof parsed.role === 'string' ? parsed.role : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      wechat: typeof parsed.wechat === 'string' ? parsed.wechat : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
    res.json({ success: true, data: fields });
  } catch (error) {
    console.error('ocr-business-card error:', error);
    res.status(500).json({ success: false, error: 'Errore OCR: ' + (error as Error).message });
  }
});

// Business card download (presigned URL) — side = 'front' | 'back'
router.get('/:clientId/contacts/:contactId/business-card/download', async (req: Request, res: Response) => {
  try {
    const { contactId } = req.params;
    const side = req.query.side === 'back' ? 'back' : 'front';
    const contacts = await clientService.getClientContacts(req.params.clientId);
    const contact = contacts.find(c => c.id === contactId);
    const s3Key = side === 'back' ? (contact as any)?.business_card_back_s3_key : contact?.business_card_s3_key;
    if (!contact || !s3Key) {
      return res.status(404).json({ success: false, error: 'Business card not found' });
    }

    const presignedUrl = await s3Service.getDownloadUrl(s3Key);
    const response: ApiResponse<any> = { success: true, data: { url: presignedUrl } };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// Business card delete — side = 'front' | 'back'
router.delete('/:clientId/contacts/:contactId/business-card', async (req: Request, res: Response) => {
  try {
    const { contactId, clientId } = req.params;
    const side = req.query.side === 'back' ? 'back' : 'front';
    const contacts = await clientService.getClientContacts(clientId);
    const contact = contacts.find(c => c.id === contactId);
    const s3Key = side === 'back' ? (contact as any)?.business_card_back_s3_key : contact?.business_card_s3_key;
    if (!contact || !s3Key) {
      return res.status(404).json({ success: false, error: 'Business card not found' });
    }

    await s3Service.deleteFile(s3Key);
    await clientService.updateContact(contactId, (side === 'back' ? {
      business_card_back_filename: null,
      business_card_back_s3_key: null,
      business_card_back_file_size: null,
    } : {
      business_card_filename: null,
      business_card_s3_key: null,
      business_card_file_size: null,
    }) as any);

    const response: ApiResponse<any> = { success: true, message: 'Business card deleted' };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

// All files attached to this client's visits, reports, projects and offers,
// newest first, each with the record it belongs to (opened from there).
router.get('/:id/documents', async (req: Request, res: Response) => {
  try {
    const rows = await AppDataSource.query(`
      SELECT * FROM (
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'visit' AS source,
               v.id::text AS parent_id, NULL::text AS company_id, NULL::text AS company_name,
               to_char(v.visit_date, 'YYYY-MM-DD') AS parent_label, u.name AS uploaded_by
          FROM visit_direct_attachments a
          JOIN visits v ON v.id = a.visit_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE v.client_id::text = $1
        UNION ALL
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'report' AS source,
               v.id::text, c.id::text, c.name,
               to_char(v.visit_date, 'YYYY-MM-DD'), u.name
          FROM visit_attachments a
          JOIN visit_reports r ON r.id = a.visit_report_id
          JOIN visits v ON v.id = r.visit_id
          LEFT JOIN companies c ON c.id = r.company_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE v.client_id::text = $1
        UNION ALL
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'project' AS source,
               p.id::text, c.id::text, c.name,
               COALESCE(p.project_code, p.project_name), u.name
          FROM project_attachments a
          JOIN projects p ON p.id = a.project_id
          LEFT JOIN companies c ON c.id = p.supplier_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE p.client_id::text = $1
        UNION ALL
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'offer' AS source,
               o.id::text, c.id::text, c.name,
               to_char(o.offer_date, 'YYYY-MM-DD'), u.name
          FROM offer_attachments a
          JOIN offers o ON o.id = a.offer_id
          LEFT JOIN companies c ON c.id = o.company_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE o.client_id::text = $1
      ) d
      ORDER BY created_at DESC`, [req.params.id]);
    res.json({ success: true, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

export default router;
