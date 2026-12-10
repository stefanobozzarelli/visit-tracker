import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import https from 'https';
import { AppDataSource } from '../config/database';
import { authMiddleware } from '../middleware/auth';
import { getJwtSecret } from '../config/jwtSecret';
import { suggestTasks } from './email-tasks';
import { TodoService } from '../services/TodoService';
import { EmailService } from '../services/EmailService';

/**
 * Forwarded emails → Attività.
 *
 * Any mailbox (Gmail, Microsoft, others) forwards an email to attivita@<INBOUND_EMAIL_DOMAIN>.
 * The domain's MX records point to Brevo (inbound1/inbound2.sendinblue.com), Brevo parses the email
 * and POSTs it to /api/email-tasks/inbound/<token>. We find the TradeFlow user from the sender address,
 * let Claude propose the tasks, create them with the email's attachments, and reply to the sender.
 *
 * Env: INBOUND_EMAIL_DOMAIN (e.g. in.primulaitaly.com), BREVO_API_KEY, ANTHROPIC_API_KEY,
 * optional EMAIL_TASK_SENDERS = "other@gmail.com=user@primulaitaly.com, ..." for extra addresses.
 */
const router = Router();
const todoService = new TodoService();
const emailService = new EmailService();

const MAX_ATTACHMENT = 15 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const SPAM_LIMIT = 5;

/** Secret part of the webhook URL (Brevo inbound webhooks are not signed). */
export const inboundToken = () =>
  crypto.createHash('sha256').update(`${getJwtSecret()}:email-inbound`).digest('hex').slice(0, 32);

export const inboundDomain = () => (process.env.INBOUND_EMAIL_DOMAIN || '').trim().toLowerCase();
export const inboundAddress = () => (inboundDomain() ? `attivita@${inboundDomain()}` : null);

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

type UserRow = { id: string; name: string; email: string; language: string | null };

async function findUser(address: string): Promise<UserRow | null> {
  const a = address.trim().toLowerCase();
  if (!a) return null;
  const aliases = (process.env.EMAIL_TASK_SENDERS || '').split(/[,;\n]/).map(s => s.trim().toLowerCase()).filter(Boolean);
  const target = aliases.map(s => s.split('=')).find(([from]) => from?.trim() === a)?.[1]?.trim() || a;
  const rows: UserRow[] = await AppDataSource.query(
    `SELECT id, name, email, language FROM users WHERE LOWER(email) = $1 OR LOWER(COALESCE(ms_email, '')) = $1 LIMIT 1`,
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
  if (spam > SPAM_LIMIT) return console.log(`[EmailInbound] skipped (spam ${spam})`);

  // Forged senders: refuse what the receiving server marked as failing SPF/DMARC
  const auth = JSON.stringify(item?.Headers?.['Authentication-Results'] || item?.Headers?.['authentication-results'] || '').toLowerCase();
  if (/dmarc=fail|spf=fail/.test(auth)) return console.log('[EmailInbound] skipped: SPF/DMARC fail');

  const user = await findUser(fromAddr);
  if (!user) return console.log('[EmailInbound] skipped: sender is not a TradeFlow user');

  const lang = ['it', 'en', 'zh'].includes(String(user.language)) ? String(user.language) : 'it';
  const subject = String(item?.Subject || '').trim() || '(senza oggetto)';
  const body = String(item?.RawTextBody || '').trim() || htmlToText(String(item?.RawHtmlBody || '')) || String(item?.ExtractedMarkdownMessage || '');

  let result: { summary: string; tasks: any[] };
  try {
    result = await suggestTasks({
      subject, body, lang, me: user.name, forwarded: true,
      from: `${item?.From?.Name || ''} <${fromAddr}>`.trim(), received: String(item?.SentAtDate || ''),
    });
  } catch (err: any) {
    console.error('[EmailInbound] AI error:', err?.message || err);
    await emailService.sendInboundTasksResult(user.email, lang, { subject, summary: '', tasks: [], error: 'ai' });
    return;
  }
  if (!result.tasks.length) {
    result.tasks = [{ title: subject.slice(0, 200), description: '', due_date: null, priority: 1, client_id: null, company_id: null, assigned_to_user_id: null }];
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

  const header = `\n\n---\nEmail inoltrata a TradeFlow\nOggetto: ${subject}\nDa: ${fromAddr}${item?.SentAtDate ? `\nData: ${item.SentAtDate}` : ''}`;
  const created: { id: string; title: string; due_date: string | null }[] = [];
  for (const t of result.tasks) {
    try {
      const assignee = t.assigned_to_user_id || user.id;
      const todo = await todoService.createTodo(
        t.title, t.client_id || undefined, t.company_id || undefined, assignee, user.id,
        t.due_date ? new Date(t.due_date) : undefined,
        undefined, undefined, undefined, undefined, t.priority, undefined, 'work',
        (t.description + header).trim(),
      );
      for (const f of files) await todoService.addAttachment(todo.id, user.id, f.name, f.size, f.key);
      created.push({ id: todo.id, title: t.title, due_date: t.due_date });
      if (assignee !== user.id) {
        const [a]: { email: string; name: string }[] = await AppDataSource.query(`SELECT email, name FROM users WHERE id = $1`, [assignee]);
        if (a?.email) emailService.sendTaskAssignedEmail(a.email, a.name, {
          title: t.title, due_date: t.due_date || '', priority: t.priority, assigned_by: user.name,
        }).catch(() => undefined);
      }
    } catch (err: any) {
      console.error('[EmailInbound] create error:', err?.message || err);
    }
  }
  console.log(`[EmailInbound] ${created.length} task(s), ${files.length} attachment(s) for user ${user.id}`);
  await emailService.sendInboundTasksResult(user.email, lang, { subject, summary: result.summary, tasks: created, error: created.length ? undefined : 'create' });
}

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
router.get('/inbound-info', authMiddleware, (_req: Request, res: Response) => {
  res.json({ success: true, data: { address: inboundAddress() } });
});

export default router;
