import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { Sample, SAMPLE_STATUSES } from '../entities/Sample';
import { Project } from '../entities/Project';
import { PermissionService } from '../services/PermissionService';
import { canAccessClient, isPrivileged, deny } from '../utils/access';

/**
 * Samples ("Campioni") requested by clients. Same visibility as projects:
 * a user sees the samples of the clients they can see.
 */
const router = Router();
router.use(authMiddleware);

const repo = () => AppDataSource.getRepository(Sample);
const permissionService = new PermissionService();

const fail = (res: Response, error: unknown, status = 500) =>
  res.status(status).json({ success: false, error: (error as Error).message });

const RELATIONS = ['client', 'company', 'project', 'article', 'created_by_user', 'updated_by_user'];

const str = (v: any): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s : null;
};
const date = (v: any): string | null => {
  const s = str(v);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

/** Only the user-facing fields of a sample, with names of who wrote it (no user records). */
function present(s: Sample) {
  const { created_by_user, updated_by_user, project, article, ...rest } = s as any;
  return {
    ...rest,
    project: project ? { id: project.id, project_name: project.project_name, project_code: project.project_code, project_number: project.project_number } : null,
    article: article ? { id: article.id, code: article.code, description: article.description, discontinued: article.discontinued } : null,
    created_by_name: created_by_user?.name || null,
    updated_by_name: updated_by_user?.name || null,
  };
}

/** Reads the editable fields from the body; client/company/project come from the project when given. */
async function readBody(body: any, existing?: Sample): Promise<Partial<Sample>> {
  const out: Partial<Sample> = {};
  if ('project_id' in body) out.project_id = str(body.project_id);
  const projectId = out.project_id !== undefined ? out.project_id : existing?.project_id;
  if (projectId && (!existing || out.project_id !== undefined)) {
    const project = await AppDataSource.getRepository(Project).findOne({ where: { id: projectId } });
    if (!project) throw Object.assign(new Error('Progetto non trovato'), { status: 400 });
    out.client_id = project.client_id;
    out.company_id = project.supplier_id || null;
  }
  if (out.client_id === undefined && 'client_id' in body) out.client_id = str(body.client_id) as string;
  if (out.company_id === undefined && 'company_id' in body) out.company_id = str(body.company_id);
  if ('article_id' in body) out.article_id = str(body.article_id);
  if ('description' in body) out.description = str(body.description) as string;
  if ('format' in body) out.format = str(body.format);
  if ('quantity' in body) out.quantity = str(body.quantity);
  if ('requested_date' in body) out.requested_date = date(body.requested_date);
  if ('sent_date' in body) out.sent_date = date(body.sent_date);
  if ('notes' in body) out.notes = str(body.notes);
  if ('status' in body) {
    if (!SAMPLE_STATUSES.includes(body.status)) throw Object.assign(new Error('Stato non valido'), { status: 400 });
    out.status = body.status;
  }
  // Writing a shipping date marks the sample as sent
  if (out.sent_date && out.status === undefined) out.status = 'inviato';
  return out;
}

// List: ?client_id= | ?project_id= | ?company_id=
router.get('/', async (req: Request, res: Response) => {
  try {
    const qb = repo().createQueryBuilder('s')
      .leftJoinAndSelect('s.client', 'client')
      .leftJoinAndSelect('s.company', 'company')
      .leftJoinAndSelect('s.project', 'project')
      .leftJoinAndSelect('s.article', 'article')
      .leftJoinAndSelect('s.created_by_user', 'created_by_user')
      .leftJoinAndSelect('s.updated_by_user', 'updated_by_user')
      .orderBy('COALESCE(s.requested_date, s.created_at::date)', 'DESC')
      .addOrderBy('s.created_at', 'DESC');
    const { client_id, project_id, company_id } = req.query as Record<string, string>;
    if (client_id) qb.andWhere('s.client_id = :client_id', { client_id });
    if (project_id) qb.andWhere('s.project_id = :project_id', { project_id });
    if (company_id) qb.andWhere('s.company_id = :company_id', { company_id });
    if (!isPrivileged(req)) {
      const visible = await permissionService.getVisibleClients((req.user as any).id);
      if (!visible.includes('*')) {
        if (!visible.length) return res.json({ success: true, data: [] });
        qb.andWhere('s.client_id IN (:...visible)', { visible });
      }
    }
    res.json({ success: true, data: (await qb.getMany()).map(present) });
  } catch (e) { fail(res, e); }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const data = await readBody(req.body || {});
    if (!data.client_id) return fail(res, new Error('Indica il cliente o il progetto'), 400);
    if (!data.description) return fail(res, new Error('Indica articolo o descrizione'), 400);
    if (!(await canAccessClient(req, data.client_id))) return deny(res, 'Access denied to this client');
    const userId = (req.user as any).id;
    const saved = await repo().save(repo().create({
      status: 'richiesto',
      requested_date: new Date().toISOString().slice(0, 10),
      ...data,
      created_by_user_id: userId,
      updated_by_user_id: userId,
    }));
    const full = await repo().findOne({ where: { id: saved.id }, relations: RELATIONS });
    res.status(201).json({ success: true, data: present(full!) });
  } catch (e: any) { fail(res, e, e?.status || 500); }
});

router.put('/:id', async (req: Request, res: Response) => {
  try {
    const sample = await repo().findOne({ where: { id: req.params.id } });
    if (!sample) return fail(res, new Error('Campione non trovato'), 404);
    if (!(await canAccessClient(req, sample.client_id))) return deny(res, 'Access denied to this client');
    const data = await readBody(req.body || {}, sample);
    if (data.client_id && data.client_id !== sample.client_id && !(await canAccessClient(req, data.client_id))) {
      return deny(res, 'Access denied to this client');
    }
    if ('description' in data && !data.description) return fail(res, new Error('Indica articolo o descrizione'), 400);
    if (data.status === 'richiesto' && !('sent_date' in data)) data.sent_date = null;
    Object.assign(sample, data, { updated_by_user_id: (req.user as any).id });
    await repo().save(sample);
    const full = await repo().findOne({ where: { id: sample.id }, relations: RELATIONS });
    res.json({ success: true, data: present(full!) });
  } catch (e: any) { fail(res, e, e?.status || 500); }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const sample = await repo().findOne({ where: { id: req.params.id } });
    if (!sample) return fail(res, new Error('Campione non trovato'), 404);
    if (!(await canAccessClient(req, sample.client_id))) return deny(res, 'Access denied to this client');
    await repo().remove(sample);
    res.json({ success: true });
  } catch (e) { fail(res, e); }
});

export default router;
