import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { expandCompanyGroups } from '../middleware/companyGroups';
import { ArticleService, SalesFilters, articleCompanies } from '../services/ArticleService';
import { AppDataSource } from '../config/database';
import multer from 'multer';
import { MAX_UPLOAD_BYTES } from '../config/uploads';

const router = Router();
const service = new ArticleService();

router.use(authMiddleware);

// Article search for offers: every user who works with the supplier (no sales figures)
router.get('/lookup', async (req: Request, res: Response) => {
  try {
    const companyId = String(req.query.company_id || '');
    if (!companyId) return res.status(400).json({ success: false, error: 'company_id is required' });
    const user = req.user as any;
    if (!['master_admin', 'admin', 'manager'].includes(user?.role)) {
      const rows = await AppDataSource.query(
        `SELECT 1 FROM user_companies WHERE user_id::text = $1 AND company_id::text = $2 LIMIT 1`, [user?.id, companyId]);
      if (!rows.length) return res.status(403).json({ success: false, error: 'Access denied to this supplier' });
    }
    const sources = (await articleCompanies([companyId])).get(companyId) || [companyId];
    res.json({ success: true, data: await service.lookup(sources, String(req.query.q || ''), Math.min(Number(req.query.limit) || 20, 50)) });
  } catch (e) { res.status(500).json({ success: false, error: (e as Error).message }); }
});

// Supplier card, "Eliminazioni": articles leaving or out of the collection, by year.
// Same access as the article search (no sales figures).
router.get('/eliminations', async (req: Request, res: Response) => {
  try {
    const companyId = String(req.query.company_id || '');
    if (!companyId) return res.status(400).json({ success: false, error: 'company_id is required' });
    const user = req.user as any;
    const [company] = await AppDataSource.query(`SELECT group_members FROM companies WHERE id::text = $1`, [companyId]);
    let ids: string[] = [...new Set([companyId, ...((company?.group_members as string[]) || [])])];
    if (!['master_admin', 'admin', 'manager'].includes(user?.role)) {
      const rows: { id: string }[] = await AppDataSource.query(
        `SELECT company_id::text AS id FROM user_companies WHERE user_id::text = $1`, [user?.id]);
      const mine = new Set(rows.map(r => r.id));
      ids = ids.filter(cid => mine.has(cid));
      if (!ids.length) return res.status(403).json({ success: false, error: 'Access denied to this supplier' });
    }
    // Companies that use another company's price list see its articles
    const sources = await articleCompanies(ids);
    ids = [...new Set(ids.flatMap(cid => sources.get(cid) || [cid]))];
    const data = await AppDataSource.query(
      `SELECT a.id::text AS id, a.company_id::text AS company_id, c.name AS company_name, a.code, a.description,
              a.lifecycle_status, a.elimination_year, a.on_request_note, r.code AS replaced_by_code
         FROM articles a
         JOIN companies c ON c.id = a.company_id
         LEFT JOIN articles r ON r.id = a.replaced_by_id
        WHERE a.company_id::text = ANY($1::text[])
          AND (a.lifecycle_status IN ('eliminazione_programmata', 'eliminato') OR a.discontinued = true)
        ORDER BY a.elimination_year DESC NULLS LAST, a.code
        LIMIT 2000`, [ids]);
    res.json({ success: true, data });
  } catch (e) { res.status(500).json({ success: false, error: (e as Error).message }); }
});

// Everything else: same access as invoices (master_admin, or admin with revenue access)
router.use(expandCompanyGroups(['/', '/summary', '/unmatched']));
router.use((req: Request, res: Response, next) => {
  const user = req.user as any;
  if (user?.role === 'master_admin') return next();
  if (user?.role === 'admin' && user?.can_view_revenue) return next();
  return res.status(403).json({ success: false, error: 'Revenue access not authorized' });
});

const isDay = (v: any) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const filters = (req: Request): SalesFilters => ({
  company_id: (req.query.company_id as string) || undefined,
  company_ids: req.query.company_ids ? String(req.query.company_ids).split(',').filter(Boolean) : undefined,
  client_id: (req.query.client_id as string) || undefined,
  start_date: isDay(req.query.start_date) ? (req.query.start_date as string) : undefined,
  end_date: isDay(req.query.end_date) ? (req.query.end_date as string) : undefined,
});
const fail = (res: Response, error: unknown, status = 500) =>
  res.status(status).json({ success: false, error: (error as Error).message });

router.get('/', async (req: Request, res: Response) => {
  try {
    const data = await service.listArticles({
      ...filters(req),
      search: req.query.search as string,
      code_search: req.query.code as string,
      description_search: req.query.description as string,
      only_sold: req.query.only_sold === 'true',
      sort: req.query.sort as string,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 50,
    });
    res.json({ success: true, data });
  } catch (e) { fail(res, e); }
});

router.get('/summary', async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await service.summary(filters(req)) }); } catch (e) { fail(res, e); }
});

router.get('/unmatched', async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await service.unmatchedCodes(filters(req)) }); } catch (e) { fail(res, e); }
});

// Links a code written on invoices to an article of the price list
router.post('/link-code', async (req: Request, res: Response) => {
  try {
    const { company_id, code, article_id } = req.body || {};
    if (!company_id || !code || !article_id) return res.status(400).json({ success: false, error: 'company_id, code and article_id are required' });
    res.json({ success: true, data: await service.linkCode(company_id, code, article_id) });
  } catch (e) { fail(res, e, 400); }
});

// Creates an article that is not in the price lists (e.g. an old version) from a code on invoices
router.post('/manual', async (req: Request, res: Response) => {
  try {
    const { company_id, code, description, unit, discontinued, replaced_by_id } = req.body || {};
    if (!company_id || !code) return res.status(400).json({ success: false, error: 'company_id and code are required' });
    res.json({ success: true, data: await service.createManualArticle({ company_id, code, description, unit, discontinued, replaced_by_id }) });
  } catch (e) { fail(res, e, 400); }
});

// Re-runs the matching for all invoice lines of a company (or of all companies)
router.post('/rematch', async (req: Request, res: Response) => {
  try {
    const companyId = req.body?.company_id;
    if (!companyId) return res.status(400).json({ success: false, error: 'company_id is required' });
    res.json({ success: true, data: await service.matchLineItems({ companyId }) });
  } catch (e) { fail(res, e); }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const data = await service.getArticleDetail(req.params.id, filters(req));
    if (!data) return res.status(404).json({ success: false, error: 'Article not found' });
    res.json({ success: true, data });
  } catch (e) { fail(res, e); }
});

// Yearly eliminations read from the supplier's PDF or e-mail: returns the codes found, nothing is saved
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });
router.post('/eliminations/extract', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const companyId = String(req.body?.company_id || '');
    if (!companyId) return res.status(400).json({ success: false, error: 'company_id is required' });
    res.json({ success: true, data: await service.extractEliminations(companyId, (req as any).file || null, String(req.body?.text || '')) });
  } catch (e) { fail(res, e, 400); }
});

// Yearly eliminations: one state and year for a list of codes of one supplier
router.post('/lifecycle', async (req: Request, res: Response) => {
  try {
    const { company_id, codes, status, year } = req.body || {};
    if (!company_id) return res.status(400).json({ success: false, error: 'company_id is required' });
    const list: string[] = Array.isArray(codes) ? codes : String(codes || '').split(/[\n,;\t]+/);
    const y = year === undefined || year === null || year === '' ? null : Number(year);
    res.json({ success: true, data: await service.bulkLifecycle(company_id, list, status, y) });
  } catch (e) { fail(res, e, 400); }
});

router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { discontinued, replaced_by_id, lifecycle_status, elimination_year, on_request_note } = req.body || {};
    await service.updateStatus(req.params.id, { discontinued, replaced_by_id, lifecycle_status, elimination_year, on_request_note });
    res.json({ success: true });
  } catch (e) { fail(res, e, 400); }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await service.deleteManualArticle(req.params.id);
    res.json({ success: true });
  } catch (e) { fail(res, e, 400); }
});

router.delete('/:id/aliases/:code', async (req: Request, res: Response) => {
  try {
    await service.unlinkCode(req.params.id, req.params.code);
    res.json({ success: true });
  } catch (e) { fail(res, e); }
});

export default router;
