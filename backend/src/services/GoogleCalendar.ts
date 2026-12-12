import jwt from 'jsonwebtoken';
import { AppDataSource } from '../config/database';
import { getJwtSecret } from '../config/jwtSecret';

/**
 * Google Calendar for Da Fare.
 *
 * Each TradeFlow user links their own Google account (Profilo → "Collega Google Calendar", OAuth with
 * offline access; the refresh token is kept in users.google_refresh_token). In a Da Fare they pick one of
 * their calendars: the due date becomes an event there (todo_items.calendar_id / calendar_user_id /
 * calendar_event_id) and the reminder (reminder_at) becomes the event's popup notification.
 *
 * Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (OAuth client "Web application" with redirect URI
 * <backend>/api/google/callback), optional BACKEND_PUBLIC_URL and FRONTEND_URL.
 */
const SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
];
const API = 'https://www.googleapis.com/calendar/v3';

export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

const backendUrl = () => {
  if (process.env.BACKEND_PUBLIC_URL) return process.env.BACKEND_PUBLIC_URL.replace(/\/+$/, '');
  if (process.env.RAILWAY_PUBLIC_DOMAIN) return `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;
  return 'https://visit-tracker-backend-production.up.railway.app';
};
export const frontendUrl = () => (process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app').replace(/\/+$/, '');
const redirectUri = () => `${backendUrl()}/api/google/callback`;

/** Google sign-in page for this user (state = short-lived signed token with the user id). */
export function authUrl(userId: string, back: string): string {
  const state = jwt.sign({ uid: userId, back, p: 'google' }, getJwtSecret(), { expiresIn: '15m' });
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export function readState(state: string): { uid: string; back: string } | null {
  try {
    const d: any = jwt.verify(state, getJwtSecret());
    return d?.p === 'google' && d.uid ? { uid: String(d.uid), back: String(d.back || '/profile') } : null;
  } catch { return null; }
}

async function tokenRequest(params: Record<string, string>): Promise<any> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '', client_secret: process.env.GOOGLE_CLIENT_SECRET || '', ...params,
    }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error_description || j?.error || `Google ${r.status}`), { code: j?.error });
  return j;
}

/** OAuth callback: saves the refresh token and the Google email on the user. */
export async function finishAuth(userId: string, code: string): Promise<string> {
  const t = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() });
  let email = '';
  try { email = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString()).email || ''; } catch { /* no email */ }
  if (!t.refresh_token) throw new Error('Google non ha dato l\'accesso permanente: riprova');
  await AppDataSource.query(`UPDATE users SET google_refresh_token = $1, google_email = $2 WHERE id = $3`, [t.refresh_token, email || null, userId]);
  tokens.delete(userId);
  return email;
}

export async function disconnect(userId: string): Promise<void> {
  const [row] = await AppDataSource.query(`SELECT google_refresh_token FROM users WHERE id = $1`, [userId]);
  if (row?.google_refresh_token) {
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(row.google_refresh_token)}`, { method: 'POST' }).catch(() => undefined);
  }
  await AppDataSource.query(`UPDATE users SET google_refresh_token = NULL, google_email = NULL WHERE id = $1`, [userId]);
  tokens.delete(userId);
}

const tokens = new Map<string, { token: string; exp: number }>();

/** Access token of the user's Google account, or null if not linked (or access revoked). */
async function accessToken(userId: string): Promise<string | null> {
  if (!googleConfigured()) return null;
  const c = tokens.get(userId);
  if (c && c.exp > Date.now() + 60_000) return c.token;
  const [row] = await AppDataSource.query(`SELECT google_refresh_token FROM users WHERE id = $1`, [userId]);
  if (!row?.google_refresh_token) return null;
  try {
    const t = await tokenRequest({ refresh_token: row.google_refresh_token, grant_type: 'refresh_token' });
    tokens.set(userId, { token: t.access_token, exp: Date.now() + Number(t.expires_in || 3000) * 1000 });
    return t.access_token;
  } catch (err: any) {
    if (err?.code === 'invalid_grant') {
      // Access removed from the Google account: unlink, the user can link again from Profilo
      await AppDataSource.query(`UPDATE users SET google_refresh_token = NULL WHERE id = $1`, [userId]);
    }
    throw err;
  }
}

async function gapi(userId: string, method: string, path: string, body?: any): Promise<any> {
  const token = await accessToken(userId);
  if (!token) throw Object.assign(new Error('Google Calendar non collegato'), { status: 409 });
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return null;
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error?.message || `Google Calendar ${r.status}`), { status: r.status });
  return j;
}

export async function status(userId: string): Promise<{ configured: boolean; connected: boolean; email: string | null }> {
  const [row] = await AppDataSource.query(
    `SELECT google_email, (google_refresh_token IS NOT NULL) AS connected FROM users WHERE id = $1`, [userId],
  );
  return { configured: googleConfigured(), connected: !!row?.connected, email: row?.google_email || null };
}

export type GCalendar = { id: string; name: string; primary: boolean; color: string | null; timeZone: string | null };

/** Calendars the user can add events to (owner or writer), main one first. */
export async function listCalendars(userId: string): Promise<GCalendar[]> {
  const j = await gapi(userId, 'GET', '/users/me/calendarList?minAccessRole=writer&maxResults=250');
  return (j?.items || [])
    .map((c: any) => ({
      id: String(c.id), name: String(c.summaryOverride || c.summary || c.id), primary: !!c.primary,
      color: c.backgroundColor || null, timeZone: c.timeZone || null,
    }))
    .sort((a: GCalendar, b: GCalendar) => (a.primary === b.primary ? a.name.localeCompare(b.name) : a.primary ? -1 : 1));
}

/** UTC instant of 00:00 of `day` (YYYY-MM-DD) in time zone `tz`. */
export function zonedMidnight(day: string, tz: string): Date {
  const guess = new Date(`${day}T00:00:00Z`);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(guess);
    const g = (t: string) => Number(parts.find(p => p.type === t)?.value);
    const asLocal = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
    return new Date(guess.getTime() - (asLocal - guess.getTime()));
  } catch { return guess; }
}

const dayStr = (v: any): string | null => {
  if (!v) return null;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

export type TodoRow = {
  id: string; title: string; description: string | null; status: string; due_date: any; reminder_at: any;
  calendar_id: string | null; calendar_user_id: string | null; calendar_event_id: string | null;
  client_name?: string | null; company_name?: string | null;
};

/**
 * Builds the Google event of a Da Fare:
 * - due date → all-day event that day; the reminder, if before that day, is its popup notification;
 * - reminder on the due day itself, or no due date → event at the reminder's time, notifying at once.
 */
export function buildEvent(t: TodoRow, tz: string) {
  // Closed (even before the due date): no event in the calendar; reopening it puts the event back
  if (t.status === 'done') return null;
  const due = dayStr(t.due_date);
  const rem = t.reminder_at ? new Date(t.reminder_at) : null;
  const done = t.status === 'done';
  const where = [t.client_name, t.company_name].filter(Boolean).join(' · ');
  const ev: any = {
    summary: `${done ? '✓ ' : ''}${t.title}`,
    description: [t.description || '', where, `TradeFlow: ${frontendUrl()}/todos/${t.id}`].filter(Boolean).join('\n\n'),
    source: { title: 'TradeFlow', url: `${frontendUrl()}/todos/${t.id}` },
    reminders: { useDefault: false, overrides: [] as any[] },
  };
  if (due && (!rem || rem.getTime() < zonedMidnight(due, tz).getTime())) {
    ev.start = { date: due };
    ev.end = { date: nextDay(due) };
    if (rem && !done) {
      const minutes = Math.round((zonedMidnight(due, tz).getTime() - rem.getTime()) / 60000);
      ev.reminders.overrides.push({ method: 'popup', minutes: Math.min(Math.max(minutes, 0), 40320) });
    }
  } else if (rem) {
    ev.start = { dateTime: rem.toISOString(), timeZone: tz };
    ev.end = { dateTime: new Date(rem.getTime() + 30 * 60000).toISOString(), timeZone: tz };
    if (!done) ev.reminders.overrides.push({ method: 'popup', minutes: 0 });
  } else {
    return null; // nothing to put on the calendar
  }
  return ev;
}

async function loadTodo(todoId: string): Promise<TodoRow | null> {
  const [t] = await AppDataSource.query(
    `SELECT t.id, t.title, t.description, t.status, t.due_date, t.reminder_at, t.calendar_id, t.calendar_user_id, t.calendar_event_id,
            c.name AS client_name, co.name AS company_name
       FROM todo_items t LEFT JOIN clients c ON c.id = t.client_id LEFT JOIN companies co ON co.id = t.company_id
      WHERE t.id = $1`, [todoId],
  );
  return t || null;
}

async function removeEvent(userId: string, calendarId: string, eventId: string): Promise<void> {
  try { await gapi(userId, 'DELETE', `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`); }
  catch (err: any) { if (err?.status !== 404 && err?.status !== 410) throw err; }
}

export type CalendarRef = { calendar_id: string | null; calendar_user_id: string | null; calendar_event_id: string | null };

/**
 * Brings the Google event in line with the Da Fare: creates, moves or deletes it.
 * `prev` = calendar and event before the change (when the calendar was switched or removed).
 */
export async function syncTodoEvent(todoId: string, prev?: CalendarRef): Promise<void> {
  const t = await loadTodo(todoId);
  if (!t) return;
  // Calendar changed: delete the event from the old one
  if (prev?.calendar_event_id && prev.calendar_id && prev.calendar_user_id &&
      (prev.calendar_id !== t.calendar_id || prev.calendar_user_id !== t.calendar_user_id)) {
    await removeEvent(prev.calendar_user_id, prev.calendar_id, prev.calendar_event_id).catch(() => undefined);
    t.calendar_event_id = null;
    await AppDataSource.query(`UPDATE todo_items SET calendar_event_id = NULL WHERE id = $1`, [todoId]);
  }
  if (!t.calendar_id || !t.calendar_user_id) return;

  let tz = 'Europe/Rome';
  try {
    const cal = await gapi(t.calendar_user_id, 'GET', `/users/me/calendarList/${encodeURIComponent(t.calendar_id)}`);
    if (cal?.timeZone) tz = cal.timeZone;
  } catch { /* default time zone */ }

  const ev = buildEvent(t, tz);
  const calPath = `/calendars/${encodeURIComponent(t.calendar_id)}/events`;
  if (!ev) {
    if (t.calendar_event_id) {
      await removeEvent(t.calendar_user_id, t.calendar_id, t.calendar_event_id);
      await AppDataSource.query(`UPDATE todo_items SET calendar_event_id = NULL WHERE id = $1`, [todoId]);
    }
    return;
  }
  if (t.calendar_event_id) {
    try {
      await gapi(t.calendar_user_id, 'PUT', `${calPath}/${encodeURIComponent(t.calendar_event_id)}`, ev);
      return;
    } catch (err: any) {
      if (err?.status !== 404 && err?.status !== 410) throw err; // deleted in Google: create it again
    }
  }
  const created = await gapi(t.calendar_user_id, 'POST', calPath, ev);
  await AppDataSource.query(`UPDATE todo_items SET calendar_event_id = $1 WHERE id = $2`, [created?.id || null, todoId]);
}

/** Before deleting a Da Fare: delete its event. */
export async function deleteTodoEvent(t: Partial<CalendarRef>): Promise<void> {
  if (t.calendar_id && t.calendar_user_id && t.calendar_event_id) await removeEvent(t.calendar_user_id, t.calendar_id, t.calendar_event_id);
}

/** Fire-and-forget wrapper: never blocks or fails the request that changed the Da Fare. */
export function syncLater(todoId: string, prev?: CalendarRef): void {
  syncTodoEvent(todoId, prev).catch(err => console.error(`[GoogleCalendar] sync ${todoId}:`, err?.message || err));
}
