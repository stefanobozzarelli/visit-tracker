import { Router, Request, Response } from 'express';
import axios from 'axios';
import crypto from 'crypto';
import https from 'https';
import { AppDataSource } from '../config/database';
import { authMiddleware } from '../middleware/auth';
import { getJwtSecret } from '../config/jwtSecret';
import { suggestTasks } from './email-tasks';
import { TodoService } from '../services/TodoService';
import { EmailService } from '../services/EmailService';
import { EmailTaskDraft } from '../entities/EmailTaskDraft';
import { MicrosoftGraphService } from '../services/MicrosoftGraphService';

/**
 * Forwarded emails → Attività.
 *
 * Any mailbox (Gmail, Microsoft, others) forwards an email to the user's personal address
 * <users.inbound_alias>@<INBOUND_EMAIL_DOMAIN> (e.g. giulia@in.primulaitaly.com), or to the generic
 * attivita@<INBOUND_EMAIL_DOMAIN>. The personal address decides whose proposal it is, so a shared
 * mailbox (several people forwarding from the same address) works; with attivita@ the sender decides.
 * The domain's MX records point to Brevo (inbound1/inbound2.sendinblue.com), Brevo parses the email
 * and POSTs it to /api/email-tasks/inbound/<token>. We find the TradeFlow user from the sender address,
 * let Claude propose the tasks, save them as a draft (EmailTaskDraft) with the email's attachments and
 * email the sender a link to review and create them (frontend /email-proposte/:id).
 *
 * Env: INBOUND_EMAIL_DOMAIN (e.g. in.primulaitaly.com), BREVO_API_KEY, ANTHROPIC_API_KEY,
 * optional EMAIL_TASK_SENDERS = "other@gmail.com=user@primulaitaly.com, ..." for extra addresses.
 */
const router = Router();
const todoService = new TodoService();
const emailService = new EmailService();

const MAX_ATTACHMENT = 15 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
// Brevo's spam score: forwarded business emails (PDF, links, signatures) often score 5-8.
// Senders are already limited to TradeFlow users and checked for SPF/DMARC, so only block clear spam.
const SPAM_LIMIT = Number(process.env.INBOUND_SPAM_LIMIT) || 15;

/** Secret part of the webhook URL (Brevo inbound webhooks are not signed). */
export const inboundToken = () =>
  crypto.createHash('sha256').update(`${getJwtSecret()}:email-inbound`).digest('hex').slice(0, 32);

export const inboundDomain = () => (process.env.INBOUND_EMAIL_DOMAIN || '').trim().toLowerCase();
export const inboundAddress = () => (inboundDomain() ? `attivita@${inboundDomain()}` : null);

const RESERVED = ['attivita', 'postmaster', 'abuse', 'noreply', 'no-reply', 'admin', 'info'];

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 40);

/** Gives every user without one a personal alias: first name, else name.surname, else name.surname2… */
export async function ensureInboundAliases(): Promise<void> {
  const rows: { id: string; name: string; email: string; inbound_alias: string | null }[] =
    await AppDataSource.query(`SELECT id, name, email, inbound_alias FROM users ORDER BY created_at`);
  const used = new Set(rows.map(r => r.inbound_alias).filter(Boolean) as string[]);
  for (const r of rows) {
    if (r.inbound_alias) continue;
    const full = slug(r.name || '') || slug((r.email || '').split('@')[0]) || 'utente';
    const first = full.split('.')[0];
    let alias = [first, full].find(a => a && !used.has(a) && !RESERVED.includes(a));
    for (let n = 2; !alias; n++) if (!used.has(`${full}${n}`)) alias = `${full}${n}`;
    await AppDataSource.query(`UPDATE users SET inbound_alias = $1 WHERE id = $2 AND inbound_alias IS NULL`, [alias, r.id]);
    used.add(alias);
  }
}

const personalAddress = (alias: string | null | undefined) => (alias && inboundDomain() ? `${alias}@${inboundDomain()}` : null);

/** Recipient aliases at our inbound domain (envelope recipients, To, Cc), without the generic attivita@. */
function personalAliases(item: any): string[] {
  const domain = inboundDomain();
  const list: string[] = [];
  const add = (v: any) => { const a = String(typeof v === 'string' ? v : v?.Address || '').trim().toLowerCase(); if (a) list.push(a); };
  for (const k of ['Recipients', 'To', 'Cc']) (Array.isArray(item?.[k]) ? item[k] : []).forEach(add);
  return [...new Set(list.filter(a => a.endsWith(`@${domain}`)).map(a => a.split('@')[0]).filter(a => a !== 'attivita'))];
}

const backendUrl = () => {
  if (process.env.BACKEND_PUBLIC_URL) return process.env.BACKEND_PUBLIC_URL.replace(/\/+$/, '');
  if (process.env.RAILWAY_PUBLIC_DOMAIN) return `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;
  return 'https://visit-tracker-backend-production.up.railway.app';
};

function brevo(method: string, path: string, body?: any): Promise<{ status: number; buf: Buffer }> {
  const data = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.brevo.com', path, method,
      headers: {
        accept: 'application/json', 'api-key': process.env.BREVO_API_KEY || '',
        ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}),
      },
    }, res => {
      const chunks: Buffer[] = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 0, buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('Brevo timeout')));
    if (data) req.write(data);
    req.end();
  });
}

/** Creates the Brevo inbound webhook for INBOUND_EMAIL_DOMAIN if it is not there yet. Called at startup. */
export async function ensureInboundWebhook(): Promise<void> {
  const domain = inboundDomain();
  if (!domain || !process.env.BREVO_API_KEY) return;
  ensureInboundAliases().catch(err => console.error('[EmailInbound] alias error:', err?.message || err));
  const url = `${backendUrl()}/api/email-tasks/inbound/${inboundToken()}`;
  try {
    const list = await brevo('GET', '/v3/webhooks?type=inbound');
    const hooks: any[] = list.status === 200 ? (JSON.parse(list.buf.toString() || '{}').webhooks || []) : [];
    if (hooks.some(h => h.url === url)) return console.log(`[EmailInbound] webhook ok for ${domain}`);
    const r = await brevo('POST', '/v3/webhooks', {
      type: 'inbound', events: ['inboundEmailProcessed'], url, domain,
      description: 'TradeFlow: email inoltrate → attività',
    });
    console.log(`[EmailInbound] webhook create for ${domain}: ${r.status} ${r.buf.toString().slice(0, 200)}`);
  } catch (err: any) {
    console.error('[EmailInbound] webhook setup error:', err?.message || err);
  }
}

type UserRow = { id: string; name: string; email: string; language: string | null; role: string };

async function findUser(address: string): Promise<UserRow | null> {
  const a = address.trim().toLowerCase();
  if (!a) return null;
  const aliases = (process.env.EMAIL_TASK_SENDERS || '').split(/[,;\n]/).map(s => s.trim().toLowerCase()).filter(Boolean);
  const target = aliases.map(s => s.split('=')).find(([from]) => from?.trim() === a)?.[1]?.trim() || a;
  const rows: UserRow[] = await AppDataSource.query(
    `SELECT id, name, email, language, role FROM users WHERE LOWER(email) = $1 OR LOWER(COALESCE(ms_email, '')) = $1 LIMIT 1`,
    [target],
  );
  return rows[0] || null;
}

const htmlToText = (h: string) => h
  .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\n{3,}/g, '\n\n').trim();

async function uploadToS3(name: string, contentType: string, buf: Buffer): Promise<string> {
  const { PutObjectCommand, S3Client } = require('@aws-sdk/client-s3');
  const { v4: uuidv4 } = require('uuid');
  const ext = name.includes('.') ? name.split('.').pop() : 'bin';
  const key = `todo-attachments/${uuidv4()}.${ext}`;
  const s3 = new S3Client({
    region: process.env.AWS_REGION || 'eu-north-1',
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID || '', secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '' },
  });
  await s3.send(new PutObjectCommand({
    Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket', Key: key, Body: buf, ContentType: contentType || 'application/octet-stream',
  }));
  return key;
}

const seen: string[] = [];

async function handleItem(item: any): Promise<void> {
  const msgId = String(item?.MessageId || item?.Uuid?.[0] || '');
  if (msgId) {
    if (seen.includes(msgId)) return;
    seen.push(msgId); if (seen.length > 300) seen.shift();
  }
  const fromAddr = String(item?.From?.Address || '');
  const spam = Number(item?.Spam?.Score ?? item?.SpamScore ?? 0);
  if (spam > SPAM_LIMIT) return console.log(`[EmailInbound] skipped (spam ${spam}, from @${fromAddr.split('@')[1] || '?'})`);

  // Forged senders: refuse what the receiving server marked as failing SPF/DMARC
  const auth = JSON.stringify(item?.Headers?.['Authentication-Results'] || item?.Headers?.['authentication-results'] || '').toLowerCase();
  if (/dmarc=fail|spf=fail/.test(auth)) return console.log('[EmailInbound] skipped: SPF/DMARC fail');

  // The sender must always be a known address (a TradeFlow user's, or one in EMAIL_TASK_SENDERS)
  const sender = await findUser(fromAddr);
  if (!sender) return console.log(`[EmailInbound] skipped: sender @${fromAddr.split('@')[1] || '?'} is not linked to a TradeFlow user`);

  // Personal address (giulia@…) → that user, even from a shared mailbox; attivita@ → the sender's user
  let user: UserRow | null = sender;
  const aliases = personalAliases(item);
  if (aliases.length) {
    await ensureInboundAliases().catch(() => undefined);
    const rows: UserRow[] = await AppDataSource.query(
      `SELECT id, name, email, language, role FROM users WHERE inbound_alias = ANY($1) LIMIT 1`, [aliases],
    );
    user = rows[0] || null;
    if (!user) return console.log(`[EmailInbound] skipped: no user for personal address ${aliases.join(', ')}`);
  }

  const lang = ['it', 'en', 'zh'].includes(String(user.language)) ? String(user.language) : 'it';
  const subject = String(item?.Subject || '').trim() || '(senza oggetto)';
  const body = String(item?.RawTextBody || '').trim() || htmlToText(String(item?.RawHtmlBody || '')) || String(item?.ExtractedMarkdownMessage || '');

  let result: { summary: string; tasks: any[] };
  try {
    result = await suggestTasks({
      subject, body, lang, me: user.name, forwarded: true, userId: user.id, role: user.role,
      from: `${item?.From?.Name || ''} <${fromAddr}>`.trim(), received: String(item?.SentAtDate || ''),
    });
  } catch (err: any) {
    console.error('[EmailInbound] AI error:', err?.message || err);
    await emailService.sendInboundTasksResult(user.email, lang, { subject, summary: '', tasks: [], error: 'ai' });
    return;
  }
  if (!result.tasks.length) {
    result.tasks = [{ title: subject.slice(0, 200), description: '', due_date: null, priority: 1, client_id: null, company_id: null, assigned_to_user_id: null, existing_todo_id: null }];
  }

  // Attachments: download once, upload once, link to each created task
  const files: { name: string; size: number; key: string }[] = [];
  const atts: any[] = (Array.isArray(item?.Attachments) ? item.Attachments : []).slice(0, MAX_ATTACHMENTS);
  for (const a of atts) {
    try {
      if (!a?.DownloadToken || Number(a.ContentLength) > MAX_ATTACHMENT) continue;
      const r = await brevo('GET', `/v3/inbound/attachments/${encodeURIComponent(a.DownloadToken)}`);
      if (r.status !== 200) { console.error(`[EmailInbound] attachment ${r.status}`); continue; }
      const name = String(a.Name || 'allegato');
      files.push({ name, size: r.buf.length, key: await uploadToS3(name, String(a.ContentType || ''), r.buf) });
    } catch (err: any) {
      console.error('[EmailInbound] attachment error:', err?.message || err);
    }
  }

  // Nothing is created yet: the proposals wait for the user's review (/email-proposte/:id)
  const draft = await draftRepo().save(draftRepo().create({
    user_id: user.id, subject, from_address: fromAddr, sent_at: String(item?.SentAtDate || ''),
    summary: result.summary, body: body.slice(0, 20000), tasks: result.tasks, attachments: files, status: 'pending',
    message_id: String(item?.Headers?.['Message-ID'] || item?.Headers?.['Message-Id'] || item?.MessageId || '').slice(0, 500),
  }));
  console.log(`[EmailInbound] draft ${draft.id}: ${result.tasks.length} proposal(s), ${files.length} attachment(s) for user ${user.id}`);
  await emailService.sendInboundTasksResult(user.email, lang, {
    subject, summary: result.summary, draftId: draft.id,
    tasks: result.tasks.map((t: any) => ({ id: '', title: t.title, due_date: t.due_date })),
  });
}

const draftRepo = () => AppDataSource.getRepository(EmailTaskDraft);

const isManager = (u: any) => ['master_admin', 'admin', 'manager'].includes(u?.role);

async function loadDraft(req: Request, res: Response): Promise<EmailTaskDraft | null> {
  const d = await draftRepo().findOne({ where: { id: String(req.params.id) } }).catch(() => null);
  const u: any = req.user;
  if (!d || (d.user_id !== u?.id && !isManager(u))) { res.status(404).json({ success: false, error: 'Proposta non trovata' }); return null; }
  return d;
}

/** Proposals waiting for review, newest first (current user). */
router.get('/drafts', authMiddleware, async (req: Request, res: Response) => {
  const rows = await draftRepo().find({ where: { user_id: (req.user as any).id, status: 'pending' }, order: { created_at: 'DESC' }, take: 50 });
  res.json({ success: true, data: rows.map(d => ({ id: d.id, subject: d.subject, from_address: d.from_address, summary: d.summary, count: d.tasks.length, created_at: d.created_at })) });
});

router.get('/drafts/:id', authMiddleware, async (req: Request, res: Response) => {
  const d = await loadDraft(req, res); if (!d) return;
  res.json({ success: true, data: d });
});

router.post('/drafts/:id/discard', authMiddleware, async (req: Request, res: Response) => {
  const d = await loadDraft(req, res); if (!d) return;
  if (d.status === 'pending') { d.status = 'discarded'; await draftRepo().save(d); }
  res.json({ success: true, data: { status: d.status } });
});

/**
 * Creates the reviewed tasks. Body: { tasks: [{ title, description, due_date, priority, client_id, company_id,
 * assigned_to_user_id, category? }], withAttachments?: boolean }
 */
router.post('/drafts/:id/confirm', authMiddleware, async (req: Request, res: Response) => {
  const d = await loadDraft(req, res); if (!d) return;
  if (d.status !== 'pending') return res.status(409).json({ success: false, error: 'Proposta già usata', data: { created: d.created } });
  const me: any = req.user;
  const list: any[] = (Array.isArray(req.body?.tasks) ? req.body.tasks : []).filter((t: any) => String(t?.title || t?.update_text || '').trim()).slice(0, 10);
  if (!list.length) return res.status(400).json({ success: false, error: 'Nessuna attività' });
  const files: { name: string; size: number; key: string }[] = req.body?.withAttachments === false ? [] : (d.attachments || []);
  const header = `\n\n---\nEmail inoltrata a TradeFlow\nOggetto: ${d.subject}\nDa: ${d.from_address}${d.sent_at ? `\nData: ${d.sent_at}` : ''}`;
  const created: { id: string; title: string; update?: boolean }[] = [];
  const today = new Date().toISOString().slice(0, 10);
  for (const t of list) {
    // Added to an open Da Fare as a sviluppo (update) instead of a new one
    if (t.existing_todo_id) {
      const todo: any = await todoService.getTodoById(String(t.existing_todo_id));
      const mine = todo && (isManager(me) || String(todo.assigned_to_user_id) === String(me.id) || String(todo.created_by_user_id) === String(me.id));
      if (!mine) continue;
      const text = String(t.update_text || [t.title, t.description].filter(Boolean).join('\n') || d.subject).trim();
      await todoService.addUpdate(todo.id, me.id, today, (text + header).trim());
      for (const f of files) await todoService.addAttachment(todo.id, me.id, f.name, f.size, f.key);
      created.push({ id: todo.id, title: String(todo.title), update: true });
      continue;
    }
    const assignee = t.assigned_to_user_id || me.id;
    const prio = [1, 2, 3].includes(Number(t.priority)) ? Number(t.priority) : 1;
    const due = typeof t.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.due_date) ? t.due_date : null;
    const todo = await todoService.createTodo(
      String(t.title).trim().slice(0, 200), t.client_id || undefined, t.company_id || undefined, assignee, me.id,
      due ? new Date(due) : undefined,
      undefined, undefined, undefined, undefined, prio, undefined, t.category || 'work',
      (String(t.description || '') + header).trim(),
    );
    await AppDataSource.query(`UPDATE todo_items SET source_email_id = $1 WHERE id = $2`, [d.id, todo.id]);
    for (const f of files) await todoService.addAttachment(todo.id, me.id, f.name, f.size, f.key);
    created.push({ id: todo.id, title: String(t.title).trim() });
    if (assignee !== me.id) {
      const [a]: { email: string; name: string }[] = await AppDataSource.query(`SELECT email, name FROM users WHERE id = $1`, [assignee]);
      if (a?.email) emailService.sendTaskAssignedEmail(a.email, a.name, {
        title: String(t.title), due_date: due || '', priority: prio, assigned_by: me.name,
      }).catch(() => undefined);
    }
  }
  d.status = 'done'; d.created = created;
  await draftRepo().save(d);
  res.json({ success: true, data: { created } });
});

/** The source email, if the user may read it: its owner, a manager, or whoever has a task made from it. */
async function loadSourceEmail(req: Request): Promise<EmailTaskDraft | null> {
  const d = await draftRepo().findOne({ where: { id: String(req.params.id) } }).catch(() => null);
  const u: any = req.user;
  if (!d) return null;
  if (d.user_id === u?.id || isManager(u)) return d;
  const rows = await AppDataSource.query(
    `SELECT 1 FROM todo_items WHERE source_email_id = $1 AND (assigned_to_user_id = $2 OR created_by_user_id = $2) LIMIT 1`, [d.id, u?.id],
  );
  return rows.length ? d : null;
}

/**
 * Saves the email an Outlook-button task comes from, so the task keeps a link to it.
 * Body: { subject, from_address, sent_at, body, web_link }. Returns { id } to pass as sourceEmailId.
 */
router.post('/source-emails', authMiddleware, async (req: Request, res: Response) => {
  const b = req.body || {};
  const str = (v: any, max: number) => String(v ?? '').slice(0, max);
  const link = str(b.web_link, 2000);
  const d = await draftRepo().save(draftRepo().create({
    user_id: (req.user as any).id, subject: str(b.subject, 1000), from_address: str(b.from_address, 500),
    sent_at: str(b.sent_at, 100), summary: '', body: str(b.body, 20000), tasks: [], attachments: [],
    status: 'done', source: 'outlook', web_link: /^https:\/\//.test(link) ? link : '',
  }));
  res.json({ success: true, data: { id: d.id } });
});

/** The original email of a task: its owner, a manager, or whoever has a task made from it may read it. */
router.get('/source-emails/:id', authMiddleware, async (req: Request, res: Response) => {
  const d = await loadSourceEmail(req);
  if (!d) return res.status(404).json({ success: false, error: 'Email non trovata' });
  res.json({ success: true, data: {
    id: d.id, subject: d.subject, from_address: d.from_address, sent_at: d.sent_at, body: d.body,
    source: d.source, web_link: d.web_link, created_at: d.created_at,
  } });
});

const msGraph = new MicrosoftGraphService();

/** Subject without the FW:/RE:/I:/R: prefixes added when forwarding or replying. */
const cleanSubject = (s: string) => {
  let out = String(s || '').trim();
  for (let i = 0; i < 5; i++) out = out.replace(/^\s*(fw|fwd|i|r|re|aw|wg|tr|rif)\s*:\s*/i, '');
  return out.trim();
};

/**
 * Link to open the original email in Outlook on the web. From the Outlook button the link is saved with the
 * task; for a forwarded email it is looked up in the user's own mailbox (Microsoft account linked in
 * Impostazioni → Outlook): first the original email by subject, else the forward itself by Message-ID.
 * Answers { url } or { reason: 'not_connected' | 'not_found' | 'error' }.
 */
router.get('/source-emails/:id/outlook-link', authMiddleware, async (req: Request, res: Response) => {
  const d = await loadSourceEmail(req);
  const u: any = req.user;
  if (!d) return res.status(404).json({ success: false, error: 'Email non trovata' });
  if (d.web_link) return res.json({ success: true, data: { url: d.web_link } });
  try {
    if (!msGraph.isConfigured() || !(await msGraph.isConnected(u.id))) return res.json({ success: true, data: { reason: 'not_connected' } });
    const token = await msGraph.getValidAccessToken(u);
    const headers = { Authorization: `Bearer ${token}` };
    const base = 'https://graph.microsoft.com/v1.0/me/messages';
    const select = '$select=subject,webLink,receivedDateTime,from';
    const subject = cleanSubject(d.subject).replace(/"/g, '').slice(0, 200);
    const fwdFrom = String(d.from_address || '').toLowerCase();
    const limit = new Date(d.created_at).getTime() + 60_000;
    if (subject) {
      const r = await axios.get(`${base}?$search=${encodeURIComponent(`"subject:${subject}"`)}&$top=25&${select}`, { headers, timeout: 15000 });
      const list: any[] = (r.data?.value || []).filter((m: any) =>
        cleanSubject(m.subject).toLowerCase() === subject.toLowerCase()
        && String(m.from?.emailAddress?.address || '').toLowerCase() !== fwdFrom
        && new Date(m.receivedDateTime).getTime() <= limit);
      list.sort((a, b) => String(b.receivedDateTime).localeCompare(String(a.receivedDateTime)));
      if (list[0]?.webLink) return res.json({ success: true, data: { url: list[0].webLink } });
    }
    if (d.message_id) {
      const id = d.message_id.replace(/'/g, "''");
      const r = await axios.get(`${base}?$filter=${encodeURIComponent(`internetMessageId eq '${id}'`)}&$top=1&${select}`, { headers, timeout: 15000 });
      const m = r.data?.value?.[0];
      if (m?.webLink) return res.json({ success: true, data: { url: m.webLink } });
    }
    res.json({ success: true, data: { reason: 'not_found' } });
  } catch (err: any) {
    console.error('[EmailInbound] outlook link:', err?.response?.status || '', err?.message || err);
    res.json({ success: true, data: { reason: 'error' } });
  }
});

/** Brevo webhook. Answers at once (Brevo retries on slow answers) and works in the background. */
router.post('/inbound/:token', (req: Request, res: Response) => {
  const a = Buffer.from(String(req.params.token || ''));
  const b = Buffer.from(inboundToken());
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(404).end();
  res.status(200).json({ ok: true });
  const items: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
  (async () => {
    for (const it of items) {
      try { await handleItem(it); } catch (err: any) { console.error('[EmailInbound] error:', err?.message || err); }
    }
  })();
});

/** The address to forward emails to (shown in the app), or null if not configured. */
router.get('/inbound-info', authMiddleware, async (req: Request, res: Response) => {
  let personal: string | null = null;
  try {
    if (inboundDomain()) {
      await ensureInboundAliases();
      const rows = await AppDataSource.query(`SELECT inbound_alias FROM users WHERE id = $1`, [(req as any).user?.id]);
      personal = personalAddress(rows[0]?.inbound_alias);
    }
  } catch (err: any) {
    console.error('[EmailInbound] alias error:', err?.message || err);
  }
  res.json({ success: true, data: { address: personal || inboundAddress(), generic: inboundAddress() } });
});

export default router;
