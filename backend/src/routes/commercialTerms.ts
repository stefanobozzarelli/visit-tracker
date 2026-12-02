import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { isPrivileged, canAccessClient, deny } from '../utils/access';

/**
 * Commercial terms (revisione Roberta, slides 3 and 5):
 * - exclusive or not for each client–supplier relationship, with territory and validity
 * - series granted in exclusive to a client (e.g. decided at Cersaie)
 * - general conditions published once per supplier and shown to all its clients
 * Users who are not admins or managers see only the suppliers assigned to them.
 */
const router = Router();
router.use(authMiddleware);

const EXCLUSIVITY = ['esclusiva', 'non_esclusiva'];
const dateOrNull = (v: any) => (v && /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : null);
const textOrNull = (v: any, max = 5000) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const fail = (res: Response, e: unknown, code = 500) => res.status(code).json({ success: false, error: (e as Error).message });

/** null = every supplier (admins and managers), otherwise the user's suppliers */
async function userCompanies(req: Request): Promise<string[] | null> {
  if (isPrivileged(req)) return null;
  const rows = await AppDataSource.query(`SELECT company_id::text AS id FROM user_companies WHERE user_id::text = $1`, [(req.user as any).id]);
  return rows.map((r: any) => r.id);
}
async function canUseCompany(req: Request, companyId: string): Promise<boolean> {
  const list = await userCompanies(req);
  return list === null || list.includes(String(companyId));
}

// ---------- Client side ----------

/** Terms and exclusive series of one client, for the suppliers the user works with */
router.get('/clients/:clientId', async (req: Request, res: Response) => {
  try {
    const { clientId } = req.params;
    if (!(await canAccessClient(req, clientId))) return deny(res, 'Access denied to this client');
    const list = await userCompanies(req);
    const filter = list === null ? '' : 'AND x.company_id::text = ANY($2::text[])';
    const params: any[] = list === null ? [clientId] : [clientId, list];
    const terms = await AppDataSource.query(
      `SELECT x.*, x.valid_from::text AS valid_from, x.valid_to::text AS valid_to, u.name AS updated_by FROM client_company_terms x LEFT JOIN users u ON u.id = x.updated_by_user_id
        WHERE x.client_id::text = $1 ${filter}`, params);
    const series = await AppDataSource.query(
      `SELECT x.*, x.valid_to::text AS valid_to, u.name AS created_by FROM exclusive_series x LEFT JOIN users u ON u.id = x.created_by_user_id
        WHERE x.client_id::text = $1 ${filter} ORDER BY x.series`, params);
    res.json({ success: true, data: { terms, series } });
  } catch (e) { fail(res, e); }
});

/** Set exclusive / not exclusive, territory, validity and notes of one relationship */
router.put('/clients/:clientId/companies/:companyId', async (req: Request, res: Response) => {
  try {
    const { clientId, companyId } = req.params;
    if (!(await canAccessClient(req, clientId))) return deny(res, 'Access denied to this client');
    if (!(await canUseCompany(req, companyId))) return deny(res, 'Access denied to this supplier');
    const b = req.body || {};
    const exclusivity = b.exclusivity ? String(b.exclusivity) : null;
    if (exclusivity && !EXCLUSIVITY.includes(exclusivity)) return fail(res, new Error('Valore di esclusiva non valido'), 400);
    const rows = await AppDataSource.query(
      `INSERT INTO client_company_terms (client_id, company_id, exclusivity, territory, valid_from, valid_to, notes, updated_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (client_id, company_id) DO UPDATE SET exclusivity = EXCLUDED.exclusivity, territory = EXCLUDED.territory,
         valid_from = EXCLUDED.valid_from, valid_to = EXCLUDED.valid_to, notes = EXCLUDED.notes,
         updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = now()
       RETURNING *`,
      [clientId, companyId, exclusivity, textOrNull(b.territory, 300), dateOrNull(b.valid_from), dateOrNull(b.valid_to), textOrNull(b.notes), (req.user as any).id],
    );
    res.json({ success: true, data: rows[0] });
  } catch (e) { fail(res, e); }
});

/** Add a series granted in exclusive */
router.post('/clients/:clientId/series', async (req: Request, res: Response) => {
  try {
    const { clientId } = req.params;
    const b = req.body || {};
    if (!b.company_id) return fail(res, new Error('company_id is required'), 400);
    if (!textOrNull(b.series)) return fail(res, new Error('Indica la serie'), 400);
    if (!(await canAccessClient(req, clientId))) return deny(res, 'Access denied to this client');
    if (!(await canUseCompany(req, b.company_id))) return deny(res, 'Access denied to this supplier');
    const rows = await AppDataSource.query(
      `INSERT INTO exclusive_series (client_id, company_id, series, decision, valid_to, notes, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [clientId, b.company_id, textOrNull(b.series, 200), textOrNull(b.decision, 200), dateOrNull(b.valid_to), textOrNull(b.notes), (req.user as any).id],
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (e) { fail(res, e); }
});

async function loadSeries(req: Request, res: Response): Promise<any | null> {
  const rows = await AppDataSource.query(`SELECT * FROM exclusive_series WHERE id::text = $1`, [req.params.id]);
  const s = rows[0];
  if (!s) { res.status(404).json({ success: false, error: 'Serie non trovata' }); return null; }
  if (!(await canAccessClient(req, s.client_id)) || !(await canUseCompany(req, s.company_id))) { deny(res); return null; }
  return s;
}

router.put('/series/:id', async (req: Request, res: Response) => {
  try {
    const s = await loadSeries(req, res); if (!s) return;
    const b = req.body || {};
    const series = b.series !== undefined ? textOrNull(b.series, 200) : s.series;
    if (!series) return fail(res, new Error('Indica la serie'), 400);
    const rows = await AppDataSource.query(
      `UPDATE exclusive_series SET series = $2, decision = $3, valid_to = $4, notes = $5, updated_at = now() WHERE id = $1 RETURNING *`,
      [s.id, series, b.decision !== undefined ? textOrNull(b.decision, 200) : s.decision,
        b.valid_to !== undefined ? dateOrNull(b.valid_to) : s.valid_to, b.notes !== undefined ? textOrNull(b.notes) : s.notes],
    );
    res.json({ success: true, data: rows[0] });
  } catch (e) { fail(res, e); }
});

router.delete('/series/:id', async (req: Request, res: Response) => {
  try {
    const s = await loadSeries(req, res); if (!s) return;
    await AppDataSource.query(`DELETE FROM exclusive_series WHERE id = $1`, [s.id]);
    res.json({ success: true, data: { id: s.id, client_id: s.client_id } });
  } catch (e) { fail(res, e); }
});

// ---------- Supplier side ----------

/** Clients with terms or exclusive series for one supplier (only clients the user can see) */
router.get('/companies/:companyId', async (req: Request, res: Response) => {
  try {
    const { companyId } = req.params;
    if (!(await canUseCompany(req, companyId))) return deny(res, 'Access denied to this supplier');
    let terms = await AppDataSource.query(
      `SELECT x.*, x.valid_from::text AS valid_from, x.valid_to::text AS valid_to, c.name AS client_name FROM client_company_terms x JOIN clients c ON c.id = x.client_id
        WHERE x.company_id::text = $1 AND x.exclusivity IS NOT NULL ORDER BY c.name`, [companyId]);
    let series = await AppDataSource.query(
      `SELECT x.*, x.valid_to::text AS valid_to, c.name AS client_name FROM exclusive_series x JOIN clients c ON c.id = x.client_id
        WHERE x.company_id::text = $1 ORDER BY c.name, x.series`, [companyId]);
    if (!isPrivileged(req)) {
      const visible = async (rows: any[]) => (await Promise.all(rows.map(async r => ((await canAccessClient(req, r.client_id)) ? r : null)))).filter(Boolean);
      terms = await visible(terms);
      series = await visible(series);
    }
    res.json({ success: true, data: { terms, series } });
  } catch (e) { fail(res, e); }
});

// ---------- General conditions ----------

/** General conditions of one or more suppliers (?company_id=a,b) */
router.get('/conditions', async (req: Request, res: Response) => {
  try {
    let ids = String(req.query.company_id || '').split(',').map(s => s.trim()).filter(Boolean);
    const list = await userCompanies(req);
    if (list !== null) ids = ids.filter(i => list.includes(i));
    if (!ids.length) return res.json({ success: true, data: [] });
    const rows = await AppDataSource.query(
      `SELECT g.*, g.valid_from::text AS valid_from, g.valid_to::text AS valid_to, co.name AS company_name, u.name AS updated_by
         FROM general_conditions g JOIN companies co ON co.id = g.company_id
         LEFT JOIN users u ON u.id = COALESCE(g.updated_by_user_id, g.created_by_user_id)
        WHERE g.company_id::text = ANY($1::text[])
        ORDER BY COALESCE(g.valid_from, g.created_at::date) DESC, g.title`, [ids]);
    res.json({ success: true, data: rows });
  } catch (e) { fail(res, e); }
});

router.get('/conditions/:id', async (req: Request, res: Response) => {
  try {
    const rows = await AppDataSource.query(
      `SELECT g.*, g.valid_from::text AS valid_from, g.valid_to::text AS valid_to, co.name AS company_name FROM general_conditions g JOIN companies co ON co.id = g.company_id WHERE g.id::text = $1`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ success: false, error: 'Condizioni non trovate' });
    if (!(await canUseCompany(req, rows[0].company_id))) return deny(res);
    res.json({ success: true, data: rows[0] });
  } catch (e) { fail(res, e); }
});

router.post('/conditions', async (req: Request, res: Response) => {
  try {
    const b = req.body || {};
    if (!b.company_id) return fail(res, new Error('company_id is required'), 400);
    if (!textOrNull(b.title)) return fail(res, new Error('Indica un titolo, per esempio Cersaie 2027'), 400);
    if (!(await canUseCompany(req, b.company_id))) return deny(res, 'Access denied to this supplier');
    const rows = await AppDataSource.query(
      `INSERT INTO general_conditions (company_id, title, valid_from, valid_to, content, created_by_user_id, updated_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING *`,
      [b.company_id, textOrNull(b.title, 200), dateOrNull(b.valid_from), dateOrNull(b.valid_to), textOrNull(b.content, 50000), (req.user as any).id],
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (e) { fail(res, e); }
});

router.put('/conditions/:id', async (req: Request, res: Response) => {
  try {
    const cur = (await AppDataSource.query(`SELECT * FROM general_conditions WHERE id::text = $1`, [req.params.id]))[0];
    if (!cur) return res.status(404).json({ success: false, error: 'Condizioni non trovate' });
    if (!(await canUseCompany(req, cur.company_id))) return deny(res);
    const b = req.body || {};
    const title = b.title !== undefined ? textOrNull(b.title, 200) : cur.title;
    if (!title) return fail(res, new Error('Indica un titolo'), 400);
    const rows = await AppDataSource.query(
      `UPDATE general_conditions SET title = $2, valid_from = $3, valid_to = $4, content = $5, updated_by_user_id = $6, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [cur.id, title, b.valid_from !== undefined ? dateOrNull(b.valid_from) : cur.valid_from,
        b.valid_to !== undefined ? dateOrNull(b.valid_to) : cur.valid_to,
        b.content !== undefined ? textOrNull(b.content, 50000) : cur.content, (req.user as any).id],
    );
    res.json({ success: true, data: rows[0] });
  } catch (e) { fail(res, e); }
});

router.delete('/conditions/:id', async (req: Request, res: Response) => {
  try {
    const cur = (await AppDataSource.query(`SELECT * FROM general_conditions WHERE id::text = $1`, [req.params.id]))[0];
    if (!cur) return res.status(404).json({ success: false, error: 'Condizioni non trovate' });
    if (!(await canUseCompany(req, cur.company_id))) return deny(res);
    await AppDataSource.query(`DELETE FROM general_conditions WHERE id = $1`, [cur.id]);
    res.json({ success: true });
  } catch (e) { fail(res, e); }
});

export default router;
