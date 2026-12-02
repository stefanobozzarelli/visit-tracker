import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AppDataSource } from '../config/database';
import { getJwtSecret } from '../config/jwtSecret';

/**
 * Simultaneous edits: when two people have the same record open and both save,
 * the second one is warned instead of silently overwriting the first.
 *
 * - Every response carries X-Server-Time; the app remembers it when it opens a
 *   record (GET /api/<type>/<id>) and after each of its own saves.
 * - On a save (PUT/PATCH) the app sends it back as X-Loaded-At. If someone
 *   else saved the same record after that moment (from the change history),
 *   the answer is 409 with who and when; the app asks whether to overwrite and
 *   then repeats the save with X-Force-Save: 1.
 * Saves without X-Loaded-At (offline sync, scripts, the MCP) are not checked.
 */

const SKIP_TYPES = new Set(['auth', 'search', 'parse-booking', 'integrations', 'statistics', 'mcp', 'oauth', 'changes']);
const ID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;
// Saves this close to the moment the record was opened are not counted (clock differences)
const TOLERANCE_MS = 2000;

export function editConflictMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Server-Time', new Date().toISOString());
  if (req.method !== 'PUT' && req.method !== 'PATCH') return next();
  const loadedAt = req.headers['x-loaded-at'];
  if (!loadedAt || req.headers['x-force-save']) return next();
  const since = new Date(String(loadedAt));
  if (isNaN(since.getTime())) return next();

  const parts = req.path.split('/').filter(Boolean);
  const type = parts[0];
  const id = parts.slice(1).find(p => ID_RE.test(p));
  if (!type || !id || SKIP_TYPES.has(type)) return next();

  let userId: string | null = null;
  try {
    const token = req.headers.authorization?.split(' ')[1];
    userId = token ? String((jwt.verify(token, getJwtSecret()) as any).id || '') || null : null;
  } catch { return next(); } // the route itself answers 401
  if (!userId) return next();

  AppDataSource.query(
    `SELECT user_name, method, sub_path, fields, created_at
       FROM change_logs
      WHERE entity_type = $1 AND entity_id = $2 AND created_at > $3
        AND user_id IS DISTINCT FROM $4
      ORDER BY created_at DESC LIMIT 5`,
    [type, id, new Date(since.getTime() + TOLERANCE_MS), userId],
  ).then((rows: any[]) => {
    if (!rows.length) return next();
    const last = rows[0];
    const fields = [...new Set(rows.flatMap(r => (Array.isArray(r.fields) ? r.fields : [])))].slice(0, 12);
    res.status(409).json({
      success: false,
      conflict: true,
      error: `${last.user_name || 'Un altro utente'} ha modificato questa scheda mentre la stavi modificando.`,
      changed_by: last.user_name || null,
      changed_at: last.created_at,
      changes: rows.length,
      fields,
    });
  }).catch(() => next()); // never block a save because of the check itself
}
