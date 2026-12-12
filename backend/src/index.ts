import 'reflect-metadata';
import { Client as PgClient } from 'pg';
import express from 'express';
import cors from 'cors';
import { AppDataSource } from './config/database';
import authRoutes from './routes/auth';
import clientRoutes from './routes/clients';
import companyRoutes from './routes/companies';
import visitRoutes from './routes/visits';
import adminRoutes from './routes/admin';
import todoRoutes from './routes/todos';
import searchRoutes from './routes/search';
import ordersRoutes from './routes/orders';
import invoiceRoutes from './routes/invoices';
import commissionRoutes from './routes/commissions';
import projectRoutes from './routes/projects';
import claimRoutes from './routes/claims';
import companyVisitRoutes from './routes/company-visits';
import showroomRoutes from './routes/showrooms';
import offerRoutes from './routes/offers';
import opportunityRoutes from './routes/opportunities';
import statisticsRoutes from './routes/statistics';
import tripRoutes from './routes/trips';
import parseBookingRoutes from './routes/parse-booking';
import emailTaskRoutes from './routes/email-tasks';
import emailInboundRoutes, { ensureInboundWebhook } from './routes/email-inbound';
import mcpRoutes from './routes/mcp';
import priceListRoutes from './routes/priceLists';
import articleRoutes from './routes/articles';
import leaveRoutes from './routes/leave';
import customerPriceRoutes from './routes/customerPrices';
import sampleRoutes from './routes/samples';
import changeRoutes from './routes/changes';
import commercialTermsRoutes from './routes/commercialTerms';
import { changeLogMiddleware } from './middleware/changeLog';
import { editConflictMiddleware } from './middleware/editConflict';
import { WeeklyScheduler } from './services/WeeklyScheduler';
import googleRoutes from './routes/google';
import { startTodoReminders } from './services/TodoReminders';
import { antoniolupiSchedule } from './services/commissionSchedule';
import { CommissionSchedule } from './entities/CommissionSchedule';

require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Railway sits in front of the app as one proxy: trust exactly that hop, so
// req.ip is the visitor's address and cannot be faked with X-Forwarded-For.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS) || 1);
app.disable('x-powered-by');

// Middleware
// Emails forwarded to TradeFlow (Brevo inbound webhook) can be large: own parser before the 100kb default
app.use('/api/email-tasks/inbound', express.json({ limit: '25mb' }));
app.use(express.json({ verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));
app.use(cors({ exposedHeaders: ['X-Server-Time'] }));

// Routes
// Change history (author and date of every change), recorded after each successful save
app.use('/api', editConflictMiddleware);
app.use('/api', changeLogMiddleware);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/companies', companyRoutes);
app.use('/api/visits', visitRoutes);
app.use('/api/todos', todoRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/price-lists', priceListRoutes);
app.use('/api/articles', articleRoutes);
app.use('/api/customer-prices', customerPriceRoutes);
app.use('/api/samples', sampleRoutes);
app.use('/api/changes', changeRoutes);
app.use('/api/terms', commercialTermsRoutes);
app.use('/api/commissions', commissionRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/claims', claimRoutes);
app.use('/api/company-visits', companyVisitRoutes);
app.use('/api/showrooms', showroomRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/opportunities', opportunityRoutes);
app.use('/api/statistics', statisticsRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/parse-booking', parseBookingRoutes);
app.use('/api/email-tasks', emailTaskRoutes);
app.use('/api/email-tasks', emailInboundRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api/google', googleRoutes);

// Claude connector: /mcp, /oauth/* and /.well-known/oauth-* (read-only)
app.use(mcpRoutes);

// Errors raised by middleware (oversized uploads, malformed JSON) get a short
// JSON reply instead of a stack trace.
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ success: false, error: 'File too large' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Invalid JSON' });
  }
  console.error('Unhandled error:', err?.message || err);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', version: '1.2.0' });
});

// Pre-migration: convert clients.role from PostgreSQL enum to varchar
// (TypeORM synchronize cannot change enum values; varchar is simpler and flexible)
async function runPreMigrations() {
  const connectionString = process.env.DATABASE_URL ||
    `postgresql://${process.env.DB_USERNAME || 'postgres'}:${process.env.DB_PASSWORD || 'password'}@${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || '5432'}/${process.env.DB_DATABASE || 'visit_tracker'}`;
  const pg = new PgClient({ connectionString });
  try {
    await pg.connect();
    // Convert role column from enum to varchar (safe, idempotent)
    await pg.query(`
      ALTER TABLE clients
        ALTER COLUMN role TYPE varchar
        USING role::varchar
    `);
    console.log('Pre-migration: clients.role converted to varchar');
  } catch (e: any) {
    // Ignore if already varchar or column doesn't exist yet
    if (!e.message?.includes('already exists') && !e.message?.includes('does not exist') && !e.message?.includes('varchar')) {
      console.log('Pre-migration note:', e.message);
    }
  } finally {
    await pg.end();
  }
}

// Initialize database and start server
runPreMigrations().then(() => AppDataSource.initialize())
  .then(async () => {
    console.log('Database connection established');

    // Ensure master_admin enum value and can_view_revenue column exist
    try {
      const qr = AppDataSource.createQueryRunner();
      // Add master_admin to role enum if not exists
      await qr.query(`
        DO $$ BEGIN
          ALTER TYPE users_role_enum ADD VALUE IF NOT EXISTS 'master_admin' BEFORE 'admin';
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
      `).catch(() => {});
      // Ensure can_view_revenue column exists
      await qr.query(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS can_view_revenue BOOLEAN DEFAULT false;
      `).catch(() => {});
      // Set Stefano as master_admin (one-time, safe to re-run)
      await qr.query(`
        UPDATE users SET role = 'master_admin' WHERE email = 'stefanobozzarelli@gmail.com' AND role != 'master_admin';
      `).catch(() => {});
      // Tasks created from forwarded emails before source_email_id existed: link them to their email (safe to re-run)
      await qr.query(`
        UPDATE todo_items t SET source_email_id = d.id
        FROM email_task_drafts d, jsonb_array_elements(d.created) e
        WHERE d.status = 'done' AND t.source_email_id IS NULL AND t.id::text = e->>'id'
      `).catch((e: any) => console.log('Source email backfill note:', e.message));
      // Tasks have only two states now (open 'todo' / closed 'done'): old "in progress" become open (safe to re-run)
      await qr.query(`UPDATE todo_items SET status = 'todo' WHERE status::text NOT IN ('todo', 'done')`)
        .catch((e: any) => console.log('Todo status cleanup note:', e.message));
      // Tasks closed before completed_at existed: use their last update as the closing date (safe to re-run)
      await qr.query(`UPDATE todo_items SET completed_at = updated_at WHERE status = 'done' AND completed_at IS NULL`)
        .catch((e: any) => console.log('Todo completed_at backfill note:', e.message));
      // Antoniolupi commission scale (from PROVVIGIONI ANTONIOLUPI.xlsx): created once,
      // later changes are made in the app
      await (async () => {
        const [lupi] = await qr.query(`SELECT id FROM companies WHERE lower(replace(name, ' ', '')) = 'antoniolupi' LIMIT 1`);
        if (!lupi) return;
        const [has] = await qr.query(`SELECT id FROM commission_schedules WHERE company_id = $1`, [lupi.id]);
        if (has) return;
        const repo = AppDataSource.getRepository(CommissionSchedule);
        await repo.save(repo.create({ ...antoniolupiSchedule(), company_id: lupi.id }));
        console.log('Commission scale: Antoniolupi scale created');
      })().catch((e: any) => console.log('Commission scale seed note:', e.message));
      // Unique index for commission_rates (handles NULLs)
      await qr.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_commission_rates_unique
        ON commission_rates (company_id, COALESCE(country, ''), COALESCE(client_id, '00000000-0000-0000-0000-000000000000'));
      `).catch(() => {});
      // Article matching also tries the code without leading zeros ("0013288" = "13288")
      await qr.query(`
        CREATE INDEX IF NOT EXISTS idx_articles_company_code_nozeros
        ON articles (company_id, ltrim(normalized_code, '0'));
      `).catch(() => {});
      // In-person meetings saved before trips held meetings: link each to the
      // trip of the same person whose dates include the meeting day
      await qr.query(`
        UPDATE visits v SET trip_id = t.id
          FROM trips t
         WHERE v.trip_id IS NULL AND v.meeting_type = 'in_person'
           AND t.user_id = v.visited_by_user_id
           AND t."startDate" ~ '^\\d{4}-\\d{2}-\\d{2}$' AND t."endDate" ~ '^\\d{4}-\\d{2}-\\d{2}$'
           AND v.visit_date BETWEEN t."startDate"::date AND t."endDate"::date;
      `).catch((e: any) => console.error('trip backfill:', e.message));
      // Articles marked "fuori produzione" before the three states existed
      await qr.query(`
        UPDATE articles SET lifecycle_status = 'eliminato'
        WHERE discontinued = true AND lifecycle_status = 'in_collezione';
      `).catch(() => {});
      // Articles saved before match_code/base_code existed: their code is both
      await qr.query(`
        UPDATE articles SET match_code = normalized_code, base_code = normalized_code
        WHERE match_code IS NULL;
      `).catch(() => {});
      await qr.query(`
        CREATE INDEX IF NOT EXISTS idx_articles_company_match_nozeros
        ON articles (company_id, ltrim(match_code, '0'));
      `).catch(() => {});
      // One name per country (Dec 2026): "Thailandia" was a second Thailand, the Italian
      // spellings of Italy on suppliers become "Italy" like everywhere else. Safe to re-run.
      await (async () => {
        const fixes: [string, string[]][] = [['Thailand', ['thailandia', 'tailandia']], ['Italy', ['italia']]];
        for (const [to, from] of fixes) {
          const all = [...from, to.toLowerCase()];
          await qr.query(`UPDATE clients SET country = $1 WHERE lower(trim(country)) = ANY($2) AND country <> $1`, [to, all]);
          await qr.query(`UPDATE companies SET country = $1 WHERE lower(trim(country)) = ANY($2) AND country <> $1`, [to, all]);
          await qr.query(`UPDATE company_visits SET zone = $1 WHERE lower(trim(zone)) = ANY($2) AND zone <> $1`, [to, all]);
          // user areas: drop the old spelling where the user already has the right one
          await qr.query(`DELETE FROM user_countries a WHERE lower(trim(a.country)) = ANY($2) AND a.country <> $1
                            AND EXISTS (SELECT 1 FROM user_countries b WHERE b.user_id = a.user_id AND b.country = $1)`, [to, all]);
          await qr.query(`UPDATE user_countries SET country = $1 WHERE lower(trim(country)) = ANY($2) AND country <> $1`, [to, all]);
          for (const table of ['commission_rates', 'sub_agent_commission_rates']) {
            await qr.query(`UPDATE ${table} SET country = $1 WHERE lower(trim(country)) = ANY($2) AND country <> $1`, [to, all])
              .catch((e: any) => console.log(`country names ${table}:`, e.message));
          }
        }
      })().catch((e: any) => console.error('country names:', e.message));
      // Invoice lines processed before price lists existed: link them once, in the background
      setTimeout(async () => {
        try {
          // Down payment lines read before they were recognised: out of the invoice totals
          const { InvoiceService } = require('./services/InvoiceService');
          const fixed = await new InvoiceService().fixDownPaymentLines();
          if (fixed) console.log(`Down payments: ${fixed} invoices recalculated without the down payment line`);
        } catch (e) { console.log('Down payment note:', (e as Error).message); }
        try {
          const companies = await AppDataSource.query(`
            SELECT DISTINCT inv.company_id FROM invoice_line_items li
            JOIN invoices inv ON inv.id::text = li.invoice_id::text
            WHERE li.match_status IS NULL`);
          const { ArticleService } = require('./services/ArticleService');
          const articleService = new ArticleService();
          for (const c of companies) await articleService.matchLineItems({ companyId: String(c.company_id) });
          if (companies.length) console.log(`Article matching: checked old invoice lines of ${companies.length} companies`);
          // Codes not found yet: try again, the matching gets better over time
          // (codes written another way, price lists of group companies)
          const pending = await AppDataSource.query(`
            SELECT DISTINCT invoice_id::text AS id FROM invoice_line_items WHERE match_status = 'unmatched'`);
          const ids: string[] = pending.map((r: any) => r.id);
          for (let i = 0; i < ids.length; i += 200) await articleService.matchLineItems({ invoiceIds: ids.slice(i, i + 200) });
          if (ids.length) console.log(`Article matching: re-checked ${ids.length} invoices with codes not found`);
        } catch (e) { console.log('Article matching note:', (e as Error).message); }
        try {
          // Invoice lines of articles offered at a project price: link them to the offer and the project,
          // then the "shipped" value of every project with invoice lines comes from the invoices
          const { InvoiceService } = require('./services/InvoiceService');
          const linked = await new InvoiceService().linkProjectOffers();
          if (linked) console.log(`Project offers: ${linked} invoice lines linked to their offer`);
          const projects = await AppDataSource.query(`SELECT DISTINCT project_id::text AS id FROM invoice_line_items WHERE project_id IS NOT NULL`);
          const { ProjectService } = require('./services/ProjectService');
          await new ProjectService().recalcShipped(projects.map((p: any) => p.id));
        } catch (e) { console.log('Project offers note:', (e as Error).message); }
      }, 5000);
      // Company project codes (PREFIX-YY-NNN): prefixes for all companies, codes for older projects
      try {
        const { ProjectCodeService } = require('./services/ProjectCodeService');
        const codes = new ProjectCodeService();
        const prefixes = await codes.assignMissingPrefixes();
        const renumbered = await codes.renumberSharedOnce();
        if (renumbered) console.log(`Project codes: ${renumbered} codes renumbered with the shared progressive`);
        const projects = await codes.backfill();
        if (prefixes || projects) console.log(`Project codes: ${prefixes} company prefixes, ${projects} projects coded`);
      } catch (e) { console.log('Project codes note:', (e as Error).message); }
      await qr.release();
      console.log('Database schema updates applied');
    } catch (e) {
      console.log('Schema update note:', (e as Error).message);
    }

    // Start weekly email scheduler
    const weeklyScheduler = new WeeklyScheduler();
    weeklyScheduler.start();
    startTodoReminders();

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      ensureInboundWebhook();
    });
  })
  .catch(error => {
    console.error('Failed to initialize database:', error);
    process.exit(1);
  });
