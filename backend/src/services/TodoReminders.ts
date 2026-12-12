import cron from 'node-cron';
import { AppDataSource } from '../config/database';
import { EmailService } from './EmailService';

/**
 * Reminders ("allarme") of Da Fare: every minute, the open ones whose reminder_at has come get an email
 * to the assignee (once: reminder_sent_at). Reminders older than a day (server down) are skipped.
 * The Google Calendar event, when there is one, notifies on its own (services/GoogleCalendar.ts).
 */
const emailService = new EmailService();
let running = false;

export async function sendDueAlarms(): Promise<void> {
  if (running) return;
  running = true;
  try {
    // UPDATE … RETURNING: TypeORM's postgres driver answers [rows, affectedCount]
    const res: any = await AppDataSource.query(
      `UPDATE todo_items t SET reminder_sent_at = NOW()
         FROM users u
        WHERE u.id = t.assigned_to_user_id
          AND t.reminder_at IS NOT NULL AND t.reminder_sent_at IS NULL AND t.status <> 'done'
          AND t.reminder_at <= NOW() AND t.reminder_at > NOW() - INTERVAL '1 day'
        RETURNING t.id, t.title, t.description, t.due_date, t.client_id, t.company_id, u.email, u.language`,
    );
    const rows: any[] = (Array.isArray(res?.[0]) ? res[0] : Array.isArray(res) ? res : []).filter((r: any) => r && r.email);
    for (const r of rows) {
      const [names] = await AppDataSource.query(
        `SELECT (SELECT name FROM clients WHERE id = $1) AS client, (SELECT name FROM companies WHERE id = $2) AS company`,
        [r.client_id, r.company_id],
      ).catch(() => [{}]);
      const due = r.due_date ? new Date(r.due_date).toISOString().slice(0, 10).split('-').reverse().join('/') : null;
      await emailService.sendTodoAlarm(r.email, String(r.language || 'it'), {
        id: r.id, title: r.title, description: r.description, due_date: due,
        where: [names?.client, names?.company].filter(Boolean).join(' · ') || null,
      });
    }
    if (rows.length) console.log(`[TodoReminders] ${rows.length} reminder email(s) sent`);
  } catch (err: any) {
    console.error('[TodoReminders] error:', err?.message || err);
  } finally {
    running = false;
  }
}

export function startTodoReminders(): void {
  cron.schedule('* * * * *', () => { sendDueAlarms(); });
  console.log('[TodoReminders] Checking Da Fare reminders every minute');
}
