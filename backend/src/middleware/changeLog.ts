import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/database';

/**
 * Change history: after every successful create, update or delete made through
 * /api, saves who did it, when, on which record and the names of the fields sent.
 * Mounted once before the routes, so every section of the app is covered
 * without changing each route. Values are never stored, only field names.
 */

const METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Whole areas that do not change business data
const SKIP_TYPES = new Set(['auth', 'search', 'parse-booking', 'integrations', 'statistics', 'mcp', 'oauth']);
// Path parts of actions that only read or export (POST used for convenience)
const SKIP_PARTS = new Set([
  'export-excel', 'export-pdf', 'outlook-draft', 'outlook-draft-multi', 'preview', 'ask', 'login', 'register',
  'webhook', 'ocr-business-card', 'sidebar-menu-order', 'calendar-token', 'oauth',
]);
// Fields never worth listing (only names are saved anyway, never values)
const HIDDEN_FIELDS = new Set(['id', 'password', 'password_hash', 'token', 'created_at', 'updated_at']);
// Where to find the client of a record, by the first part of the API path
const CLIENT_TABLE: Record<string, string> = {
  visits: 'visits', projects: 'projects', offers: 'offers', samples: 'samples',
  orders: 'customer_orders', claims: 'claims', opportunities: 'opportunities', showrooms: 'showrooms',
  'exclusive-series': 'exclusive_series',
};

const ID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;

export async function clientOfRecord(type: string, id: string | null): Promise<string | null> {
  const table = CLIENT_TABLE[type];
  if (!table || !id) return null;
  try {
    const rows = await AppDataSource.query(`SELECT client_id::text AS c FROM ${table} WHERE id::text = $1 LIMIT 1`, [id]);
    return rows[0]?.c || null;
  } catch { return null; }
}

export function changeLogMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!METHODS.has(req.method)) return next();
  const parts = req.path.split('/').filter(Boolean);
  const type = parts[0];
  if (!type || SKIP_TYPES.has(type) || parts.some(p => SKIP_PARTS.has(p))) return next();

  const rest = parts.slice(1);
  let entityId: string | null = rest.find(p => ID_RE.test(p)) || null;
  const subPath = rest.filter(p => !ID_RE.test(p)).join('/') || null;
  const clientsIdx = parts.indexOf('clients');
  const pathClient = clientsIdx >= 0 && ID_RE.test(parts[clientsIdx + 1] || '') ? parts[clientsIdx + 1] : null;

  // Read the client before the request runs, so deleted records still find it
  const lookupType = parts.includes('series') ? 'exclusive-series' : type;
  const clientBefore = pathClient ? Promise.resolve(pathClient) : clientOfRecord(lookupType, entityId);

  let sent: any;
  const json = res.json.bind(res);
  res.json = (body: any) => { sent = body; return json(body); };

  res.on('finish', () => {
    if (res.statusCode >= 400 || !req.user) return;
    (async () => {
      const data = sent && typeof sent === 'object' ? sent.data : null;
      if (!entityId && data && typeof data === 'object' && data.id && ID_RE.test(String(data.id))) entityId = String(data.id);
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      const fields = Object.keys(body).filter(k => !HIDDEN_FIELDS.has(k)).slice(0, 30);
      if ((req as any).file || (req as any).files) fields.push('file');
      let clientId = await clientBefore;
      if (!clientId && type === 'clients') clientId = entityId;
      if (!clientId) clientId = (body.client_id && String(body.client_id)) || (data && data.client_id ? String(data.client_id) : null);
      if (!clientId && req.method === 'POST' && !subPath) clientId = await clientOfRecord(type, entityId);
      const u = req.user as any;
      await AppDataSource.query(
        `INSERT INTO change_logs (user_id, user_name, method, entity_type, entity_id, sub_path, client_id, fields)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [u.id || null, u.name || u.email || null, req.method, type.slice(0, 40), entityId,
          subPath ? subPath.slice(0, 200) : null, clientId, JSON.stringify(fields)],
      );
    })().catch(e => console.error('[changeLog]', (e as Error).message));
  });
  next();
}
