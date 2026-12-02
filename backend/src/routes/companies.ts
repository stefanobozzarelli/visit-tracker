import { Router, Request, Response } from 'express';
import { CompanyService } from '../services/CompanyService';
import { PermissionService } from '../services/PermissionService';
import { authMiddleware } from '../middleware/auth';
import { ApiResponse, CreateCompanyRequest } from '../types';
import { AppDataSource } from '../config/database';
import { isPrivileged, deny } from '../utils/access';

const router = Router();
const companyService = new CompanyService();
const permissionService = new PermissionService();

router.use(authMiddleware);

router.post('/', async (req: Request, res: Response) => {
  try {
    const data: CreateCompanyRequest = req.body;
    const company = await companyService.createCompany(data);
    const response: ApiResponse<any> = { success: true, data: company };
    res.status(201).json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;

    let allCompanies = await companyService.getCompanies();

    // Filter companies for sales_rep, admin/manager sees all
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      // For sales_rep, we need to filter companies for assigned clients
      const visibleClientIds = await permissionService.getVisibleClients(userId);

      if (!visibleClientIds.includes('*')) {
        // Get companies for each visible client
        const visibleCompanyIds = new Set<string>();
        for (const clientId of visibleClientIds) {
          const companyIds = await permissionService.getVisibleCompanies(userId, clientId);
          if (companyIds.includes('*')) {
            // If sales rep has access to all companies for this client, add all
            allCompanies.forEach(c => visibleCompanyIds.add(c.id));
          } else {
            companyIds.forEach(cId => visibleCompanyIds.add(cId));
          }
        }
        allCompanies = allCompanies.filter(company => visibleCompanyIds.has(company.id));
      }
    }

    const response: ApiResponse<any> = { success: true, data: allCompanies };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const company = await companyService.getCompanyById(req.params.id);
    if (!company) return res.status(404).json({ success: false, error: 'Company not found' });
    const response: ApiResponse<any> = { success: true, data: company };
    res.json(response);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

router.put('/:id', async (req: Request, res: Response) => {
  try {
    const { price_list_sources, ...data }: Partial<CreateCompanyRequest> & {
      group_members?: string[] | null; price_list_sources?: string[] | null;
    } = req.body || {};
    const ids = (v: any) => {
      const list = Array.isArray(v) ? [...new Set(v.map(String))].filter(id => id && id !== req.params.id) : [];
      return list.length ? list : null;
    };
    // a group (e.g. "Gruppo ABK") only puts together the statistics of its companies
    if ('group_members' in data) data.group_members = ids(data.group_members);
    let company: any = Object.keys(data).length
      ? await companyService.updateCompany(req.params.id, data as any)
      : await companyService.getCompanyById(req.params.id);
    if (!company) return res.status(404).json({ success: false, error: 'Company not found' });
    if (price_list_sources !== undefined) {
      // price lists of other companies used for this company's invoices (e.g.
      // ABK Group invoicing the articles of its brands): link its lines again
      const { ArticleService } = require('../services/ArticleService');
      const sources = ids(price_list_sources) || [];
      const before = (company as any).price_list_sources || [];
      const changed = sources.length !== before.length || sources.some((id: string) => !before.includes(id));
      if (changed) {
        new ArticleService().setPriceListSources(req.params.id, sources)
          .catch((e: Error) => console.log('Price list sources note:', e.message));
        company = { ...company, price_list_sources: sources.length ? sources : null } as any;
      }
    }
    const response: ApiResponse<any> = { success: true, data: company };
    res.json(response);
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

const canManage = (req: Request) => ['master_admin', 'admin'].includes((req.user as any)?.role);

// What still uses a company (visits, reports, invoices...), to explain why it can't be deleted
router.get('/:id/usage', async (req: Request, res: Response) => {
  try {
    const usage = await companyService.getUsage(req.params.id);
    res.json({ success: true, data: usage });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// Merge a duplicate company into another one, then delete the duplicate
router.post('/:id/merge', async (req: Request, res: Response) => {
  try {
    if (!canManage(req)) return res.status(403).json({ success: false, error: 'Solo un amministratore può unire le aziende' });
    const result = await companyService.mergeCompany(req.params.id, String(req.body?.target_id || ''));
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    if (!canManage(req)) return res.status(403).json({ success: false, error: 'Solo un amministratore può eliminare le aziende' });
    await companyService.deleteCompany(req.params.id);
    const response: ApiResponse<any> = { success: true, message: 'Company deleted' };
    res.json(response);
  } catch (error) {
    const e = error as any;
    res.status(e.status || 400).json({ success: false, error: e.message, usage: e.usage });
  }
});

// Supplier card, "Documenti": files of the meetings with the supplier, of the client
// visit reports for it, and of its projects and offers (a group includes its members).
// Non-admins: only a supplier assigned to them, and only records they may see.
router.get('/:id/documents', async (req: Request, res: Response) => {
  try {
    const user = req.user as any;
    const [company] = await AppDataSource.query(
      `SELECT id::text, group_members FROM companies WHERE id::text = $1`, [req.params.id]);
    if (!company) return res.status(404).json({ success: false, error: 'Company not found' });
    const ids: string[] = [...new Set([company.id, ...((company.group_members as string[]) || [])])];

    let clientIds: string[] | null = null; // null = every client
    let countries: string[] = [];
    if (!isPrivileged(req)) {
      const areas = await permissionService.getUserAreas(user.id);
      const mine = new Set(areas.companies.map((c: any) => c.id));
      if (!ids.some(cid => mine.has(cid))) return deny(res, 'Access denied to this supplier');
      ids.splice(0, ids.length, ...ids.filter(cid => mine.has(cid)));
      countries = areas.countries;
      const visible = await permissionService.getVisibleClients(user.id);
      clientIds = visible.includes('*') ? null : visible;
    }

    const rows: any[] = await AppDataSource.query(`
      SELECT * FROM (
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'company_visit' AS source,
               cv.id::text AS parent_id, c.id::text AS company_id, c.name AS company_name,
               NULL::text AS client_id, NULL::text AS client_name,
               to_char(cv.date, 'YYYY-MM-DD') AS parent_label, u.name AS uploaded_by,
               cv.zone, cv.created_by_user_id::text AS owner_id
          FROM company_visit_attachments a
          JOIN company_visits cv ON cv.id = a.company_visit_id
          LEFT JOIN companies c ON c.id = cv.company_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE cv.company_id::text = ANY($1::text[])
        UNION ALL
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'report',
               v.id::text, c.id::text, c.name, cl.id::text, cl.name,
               to_char(v.visit_date, 'YYYY-MM-DD'), u.name, NULL, NULL
          FROM visit_attachments a
          JOIN visit_reports r ON r.id = a.visit_report_id
          JOIN visits v ON v.id = r.visit_id
          LEFT JOIN clients cl ON cl.id = v.client_id
          LEFT JOIN companies c ON c.id = r.company_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE r.company_id::text = ANY($1::text[])
        UNION ALL
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'project',
               p.id::text, c.id::text, c.name, cl.id::text, cl.name,
               COALESCE(p.project_code, p.project_name), u.name, NULL, NULL
          FROM project_attachments a
          JOIN projects p ON p.id = a.project_id
          LEFT JOIN clients cl ON cl.id = p.client_id
          LEFT JOIN companies c ON c.id = p.supplier_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE p.supplier_id::text = ANY($1::text[])
        UNION ALL
        SELECT a.id::text, a.filename, a.file_size, a.created_at, 'offer',
               o.id::text, c.id::text, c.name, cl.id::text, cl.name,
               to_char(o.offer_date, 'YYYY-MM-DD'), u.name, NULL, NULL
          FROM offer_attachments a
          JOIN offers o ON o.id = a.offer_id
          LEFT JOIN clients cl ON cl.id = o.client_id
          LEFT JOIN companies c ON c.id = o.company_id
          LEFT JOIN users u ON u.id = a.uploaded_by_user_id
         WHERE o.company_id::text = ANY($1::text[])
      ) d
      ORDER BY created_at DESC`, [ids]);

    const allowed = rows.filter(r => {
      if (clientIds === null && isPrivileged(req)) return true;
      if (r.source === 'company_visit') return r.owner_id === user.id || !r.zone || countries.includes(r.zone);
      return !r.client_id || clientIds === null || clientIds.includes(r.client_id);
    });
    res.json({ success: true, data: allowed.map(({ zone, owner_id, ...r }) => r) });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

export default router;
