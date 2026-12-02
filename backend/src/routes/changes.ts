import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { clientOfRecord } from '../middleware/changeLog';
import { isPrivileged, canAccessClient, deny } from '../utils/access';

/**
 * Change history of one record (?entity_type=visits&entity_id=…) or of
 * everything linked to one client (?client_id=…). Visible to whoever can see
 * that record: the client rule for client records, the owner for trips.
 */
const router = Router();
router.use(authMiddleware);

router.get('/', async (req: Request, res: Response) => {
  try {
    const clientId = req.query.client_id ? String(req.query.client_id) : '';
    const type = req.query.entity_type ? String(req.query.entity_type) : '';
    const id = req.query.entity_id ? String(req.query.entity_id) : '';
    const limit = Math.min(Number(req.query.limit) || 100, 500);

    if (clientId) {
      if (!(await canAccessClient(req, clientId))) return deny(res, 'Access denied to this client');
      const rows = await AppDataSource.query(
        `SELECT id, user_id, user_name, method, entity_type, entity_id, sub_path, client_id, fields, created_at
           FROM change_logs WHERE client_id = $1 OR (entity_type = 'clients' AND entity_id = $1)
          ORDER BY created_at DESC LIMIT $2`, [clientId, limit]);
      return res.json({ success: true, data: rows });
    }

    if (!type || !id) return res.status(400).json({ success: false, error: 'client_id or entity_type and entity_id are required' });

    if (!isPrivileged(req)) {
      if (type === 'trips') {
        const own = await AppDataSource.query(`SELECT 1 FROM trips WHERE id::text = $1 AND user_id::text = $2`, [id, (req.user as any).id]);
        if (!own.length) return deny(res, 'Access denied to this trip');
      } else {
        const c = type === 'clients' ? id : await clientOfRecord(type, id);
        if (!(await canAccessClient(req, c))) return deny(res, 'Access denied');
      }
    }
    const rows = await AppDataSource.query(
      `SELECT id, user_id, user_name, method, entity_type, entity_id, sub_path, client_id, fields, created_at
         FROM change_logs WHERE entity_type = $1 AND entity_id = $2
        ORDER BY created_at DESC LIMIT $3`, [type, id, limit]);
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, error: (e as Error).message });
  }
});

export default router;
