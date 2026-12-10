import { Router, Request, Response } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { authMiddleware } from '../middleware/auth';
import { AppDataSource } from '../config/database';

/**
 * POST /api/email-tasks/suggest
 * Reads an email (sent by the Outlook panel, /outlook) and returns a short summary plus the
 * Attività to create from it, with client / supplier / assignee chosen among TradeFlow's own.
 * Nothing is saved here: the user checks the proposals and creates them with POST /api/todos.
 */
const router = Router();

const MODELS = ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-4-5'];
const MAX_BODY = 20000;
const LANG_NAME: Record<string, string> = { it: 'Italian', en: 'English', zh: 'Simplified Chinese' };

type Named = { id: string; name: string };

const TOOL = {
  name: 'propose_tasks',
  description: 'Return the summary of the email and the tasks to create in TradeFlow.',
  input_schema: {
    type: 'object' as const,
    properties: {
      analysis: { type: 'string', description: 'Think first (not shown to the user): who wrote each message of the thread and in which role (client, supplier/brand, colleague, the user), what has ALREADY been done or sent and by whom, what is still open and who must do it.' },
      summary: { type: 'string', description: 'What the email says and asks, 1-3 short sentences.' },
      tasks: {
        type: 'array',
        maxItems: 5,
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short action, starting with a verb (max ~80 chars).' },
            description: { type: 'string', description: 'What exactly to do and the useful details from the email (quantities, products, references, deadlines).' },
            due_date: { type: ['string', 'null'], description: 'YYYY-MM-DD if the email gives or implies a deadline, else null.' },
            priority: { type: 'integer', enum: [1, 2, 3], description: '1 normal, 2 important, 3 urgent.' },
            client_id: { type: ['string', 'null'], description: 'id from the CLIENTS list, only if clearly the client concerned, else null.' },
            company_id: { type: ['string', 'null'], description: 'id from the SUPPLIERS list, only if clearly the supplier/brand concerned, else null.' },
            assigned_to_user_id: { type: ['string', 'null'], description: 'id from the USERS list only if the email clearly says who must do it, else null.' },
          },
          required: ['title', 'description', 'due_date', 'priority', 'client_id', 'company_id', 'assigned_to_user_id'],
        },
      },
    },
    required: ['analysis', 'summary', 'tasks'],
  },
};

const list = (rows: Named[]) => rows.map(r => `${r.id}\t${r.name}`).join('\n');

const buildPrompt = (p: {
  today: string; lang: string; me: string; subject: string; from: string; received: string; body: string;
  clients: Named[]; companies: Named[]; users: Named[]; forwarded?: boolean;
}) => `${p.forwarded ? `${p.me} forwarded this email to TradeFlow. The real sender, date and subject are usually in the forwarded part of the body ("Da:/From:", "Inviato:/Sent:", "Oggetto:/Subject:"); any note written by ${p.me} above it tells what to do and has priority.\n\n` : ''}You help ${p.me}, a sales agent who works for Italian design brands (bathroom, furniture, lighting) with clients mostly in Asia, to turn an email into tasks ("Attività") in the TradeFlow CRM.
Today is ${p.today}.

Read the WHOLE email (including quoted/forwarded earlier messages) carefully and:
1. In "analysis", reconstruct the thread: who wrote each message and their role (client, supplier/brand, colleague, ${p.me}), what has ALREADY been done, sent or decided and by whom, and what is still open.
2. Write a short summary (1-3 sentences) of what it says and what is asked.
3. Propose only the tasks that ${p.me} or the TradeFlow team still really have to do because of this email:
   - Never propose something that someone already did: if the supplier already sent the proforma/offer/samples/credit note to the client, do NOT propose "send the proforma to the client". At most propose a follow-up only if there is a real reason (e.g. check the client received it, or a reply is awaited by a date).
   - Never propose actions that belong to the client or the supplier, unless ${p.me} has to chase or check them; then write it as "Sollecitare/Verificare …".
   - Use the facts of the email (products, quantities, amounts, references, deadlines). Do not invent.
   - Usually 1 task, sometimes 2-5 when there are clearly separate open actions. If nothing is left to do, propose a single light task such as "Archiviare/nessuna azione: …" with priority 1, and say so in the summary.
   - title: short, starts with a verb (e.g. "Inviare offerta lavabi Bjhon a Rossi Arredi").
   - description: what exactly to do and why, with the details from the email.
   - due_date: only if a date or deadline is written or clearly implied ("entro venerdì" → the date of that Friday), else null.
   - priority: 3 only if urgent, 2 if important, else 1.
   - client_id / company_id: pick the id from the lists below only when the email clearly concerns that client or supplier (sender, signature, domain, names in the text). Never invent ids.
   - assigned_to_user_id: only if the email clearly says who must do it, else null.
Write summary, titles and descriptions in ${LANG_NAME[p.lang] || 'Italian'}.
Answer only by calling the propose_tasks tool (no other text).

CLIENTS (id<TAB>name):
${list(p.clients)}

SUPPLIERS (id<TAB>name):
${list(p.companies)}

USERS (id<TAB>name):
${list(p.users)}

EMAIL
From: ${p.from}
Received: ${p.received}
Subject: ${p.subject}

${p.body}`;

export type SuggestedTask = {
  title: string; description: string; due_date: string | null; priority: number;
  client_id: string | null; company_id: string | null; assigned_to_user_id: string | null;
};

/**
 * Asks Claude for the summary and the tasks of an email. Used by the Outlook panel
 * (/suggest) and by forwarded emails (routes/email-inbound.ts).
 */
export async function suggestTasks(p: {
  subject: string; from: string; received: string; body: string; lang: string; me: string; forwarded?: boolean;
}): Promise<{ summary: string; tasks: SuggestedTask[] }> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw Object.assign(new Error('ANTHROPIC_API_KEY non configurata'), { status: 503 });

  const [clients, companies, users]: Named[][] = await Promise.all([
    AppDataSource.query(`SELECT id, name FROM clients ORDER BY name`),
    AppDataSource.query(`SELECT id, name FROM companies ORDER BY name`),
    AppDataSource.query(`SELECT id, name FROM users ORDER BY name`),
  ]);
  const prompt = buildPrompt({
    today: new Date().toISOString().slice(0, 10),
    lang: String(p.lang || 'it'), me: p.me || 'the user', forwarded: p.forwarded,
    subject: String(p.subject).slice(0, 500), from: String(p.from).slice(0, 300), received: String(p.received).slice(0, 100),
    body: String(p.body).slice(0, MAX_BODY),
    clients, companies, users,
  });

  const client = new Anthropic({ apiKey });
  let response: any = null;
  let lastError: any = null;
  for (const model of MODELS) {
    try {
      response = await client.messages.create({
        model,
        max_tokens: 6000,
        tools: [TOOL as any],
        // forced tool_choice is refused by the newer models: 'auto' + the prompt asks for the tool
        tool_choice: { type: 'auto' },
        messages: [{ role: 'user', content: prompt }],
      });
      break;
    } catch (err: any) {
      lastError = err;
      if (err?.status === 404 || err?.error?.error?.type === 'not_found_error') continue;
      throw err;
    }
  }
  if (!response) throw lastError;

  // Tool call expected; if the model answered in text, read the JSON in it
  const block = response.content.find((b: any) => b.type === 'tool_use');
  let out: any = block?.input;
  if (!out) {
    const text = response.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
    const m = text.match(/\{[\s\S]*\}/);
    try { out = m ? JSON.parse(m[0]) : {}; } catch { out = {}; }
  }
  const ids = (rows: Named[]) => new Set(rows.map(r => String(r.id)));
  const clientIds = ids(clients), companyIds = ids(companies), userIds = ids(users);
  const okId = (v: any, set: Set<string>) => (v && set.has(String(v)) ? String(v) : null);
  const okDate = (v: any) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

  const tasks: SuggestedTask[] = (Array.isArray(out.tasks) ? out.tasks : []).slice(0, 5)
    .filter((t: any) => t && String(t.title || '').trim())
    .map((t: any) => ({
      title: String(t.title).trim().slice(0, 200),
      description: String(t.description || '').trim(),
      due_date: okDate(t.due_date),
      priority: [1, 2, 3].includes(Number(t.priority)) ? Number(t.priority) : 1,
      client_id: okId(t.client_id, clientIds),
      company_id: okId(t.company_id, companyIds),
      assigned_to_user_id: okId(t.assigned_to_user_id, userIds),
    }));
  return { summary: String(out.summary || '').trim(), tasks };
}

router.post('/suggest', authMiddleware, async (req: Request, res: Response) => {
  const { subject = '', from = '', received = '', body = '', lang = 'it' } = req.body || {};
  if (!String(subject).trim() && !String(body).trim()) {
    return res.status(400).json({ success: false, error: 'Email vuota' });
  }
  try {
    const data = await suggestTasks({ subject, from, received, body, lang, me: (req.user as any)?.name || 'the user' });
    return res.json({ success: true, data });
  } catch (err: any) {
    if (err?.status === 503) return res.status(503).json({ success: false, error: err.message });
    console.error('[email-tasks] AI error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Errore AI: ' + (err?.message || String(err)) });
  }
});

export default router;
