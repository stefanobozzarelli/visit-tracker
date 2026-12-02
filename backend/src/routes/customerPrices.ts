import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authMiddleware } from '../middleware/auth';
import { MAX_UPLOAD_BYTES } from '../config/uploads';
import { AppDataSource } from '../config/database';
import { PermissionService } from '../services/PermissionService';
import { CustomerPriceService, Scope } from '../services/CustomerPriceService';

/**
 * "Prezzi clienti": what each client pays for each product.
 * Every user sees the clients of their countries and suppliers (same rules as the
 * rest of the app) and only the rows of their suppliers; admins see everything.
 * Importing files and changing rows or notes is for admins.
 */
const router = Router();
const service = new CustomerPriceService();
const permissions = new PermissionService();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });

const ADMIN_ROLES = ['admin', 'manager', 'master_admin'];
const isAdmin = (req: Request) => ADMIN_ROLES.includes((req.user as any)?.role);

router.use(authMiddleware);

async function scopeOf(req: Request): Promise<Scope> {
  if (isAdmin(req)) return { all: true, clientIds: [], companyIds: [] };
  const userId = (req.user as any).id;
  const clients = await permissions.getVisibleClients(userId);
  if (clients.includes('*')) return { all: true, clientIds: [], companyIds: [] };
  const companies: { company_id: string }[] = await AppDataSource.query(
    `SELECT company_id::text AS company_id FROM user_companies WHERE user_id::text = $1`, [userId]);
  return { all: false, clientIds: clients.map(String), companyIds: companies.map(c => c.company_id) };
}

const adminOnly = (req: Request, res: Response, next: NextFunction) =>
  isAdmin(req) ? next() : res.status(403).json({ success: false, error: 'Solo gli amministratori possono modificare i Prezzi clienti' });

const fail = (res: Response, error: unknown, status = 500) =>
  res.status(status).json({ success: false, error: (error as Error).message });

const parseJson = (v: any) => {
  if (!v) return undefined;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return undefined; }
};

// Clients with a card
router.get('/', async (req: Request, res: Response) => {
  try {
    const scope = await scopeOf(req);
    res.json({ success: true, data: { ...(await service.overview(scope)), can_edit: isAdmin(req) } });
  } catch (e) { fail(res, e); }
});

// Who pays what, across all clients
router.get('/search', async (req: Request, res: Response) => {
  try {
    const scope = await scopeOf(req);
    res.json({
      success: true,
      data: await service.search({
        q: req.query.q as string,
        company_id: (req.query.company_id as string) || undefined,
        client_id: (req.query.client_id as string) || undefined,
        kind: (req.query.kind as string) || undefined,
        limit: Number(req.query.limit) || undefined,
      }, scope),
    });
  } catch (e) { fail(res, e); }
});

router.get('/clients/:clientId', async (req: Request, res: Response) => {
  try {
    const data = await service.clientCard(req.params.clientId, await scopeOf(req));
    if (!data) return res.status(404).json({ success: false, error: 'Cliente non trovato o non visibile' });
    res.json({ success: true, data: { ...data, can_edit: isAdmin(req) } });
  } catch (e) { fail(res, e); }
});

// ---- Excel import (admins) ----

router.post('/clients/:clientId/import/preview', adminOnly, upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: 'Nessun file' });
    res.json({ success: true, data: await service.preview(req.file.buffer, req.params.clientId) });
  } catch (e) { fail(res, e, 400); }
});

router.post('/clients/:clientId/import', adminOnly, upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: 'Nessun file' });
    const user = req.user as any;
    const data = await service.import(req.file.buffer, {
      clientId: req.params.clientId,
      filename: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
      user: { id: user.id, name: user.name },
      sheets: parseJson(req.body.sheets),
      replace: req.body.replace !== 'false',
      supplierMap: parseJson(req.body.supplier_map),
    });
    res.json({ success: true, data });
  } catch (e) { fail(res, e, 400); }
});

router.delete('/imports/:id', adminOnly, async (req: Request, res: Response) => {
  try { await service.deleteImport(req.params.id); res.json({ success: true }); } catch (e) { fail(res, e); }
});

// ---- client retail price list: confirm or ignore a new invoiced price (admins) ----

router.post('/clients/:clientId/list-prices/confirm', adminOnly, async (req: Request, res: Response) => {
  try { await service.confirmListPrice(req.params.clientId, req.body || {}, (req.user as any).id); res.json({ success: true }); } catch (e) { fail(res, e, 400); }
});

router.post('/clients/:clientId/list-prices/ignore', adminOnly, async (req: Request, res: Response) => {
  try { await service.ignoreListPrice(req.params.clientId, req.body || {}, (req.user as any).id); res.json({ success: true }); } catch (e) { fail(res, e, 400); }
});

// ---- rows and notes (admins) ----

router.post('/clients/:clientId/items', adminOnly, async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await service.createItem(req.params.clientId, req.body || {}) }); } catch (e) { fail(res, e, 400); }
});

router.put('/items/:id', adminOnly, async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await service.updateItem(req.params.id, req.body || {}) }); } catch (e) { fail(res, e, 400); }
});

router.delete('/items/:id', adminOnly, async (req: Request, res: Response) => {
  try { await service.deleteItem(req.params.id); res.json({ success: true }); } catch (e) { fail(res, e); }
});

router.post('/clients/:clientId/notes', adminOnly, async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await service.createNote(req.params.clientId, req.body || {}) }); } catch (e) { fail(res, e, 400); }
});

router.put('/notes/:id', adminOnly, async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await service.updateNote(req.params.id, req.body || {}) }); } catch (e) { fail(res, e, 400); }
});

router.delete('/notes/:id', adminOnly, async (req: Request, res: Response) => {
  try { await service.deleteNote(req.params.id); res.json({ success: true }); } catch (e) { fail(res, e); }
});

export default router;
