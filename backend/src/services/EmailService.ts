import https from 'https';

export class EmailService {
  private apiKey: string;
  private fromEmail: string;
  private fromName: string;

  constructor() {
    this.apiKey = process.env.BREVO_API_KEY || '';
    this.fromEmail = process.env.EMAIL_FROM_ADDRESS || 'tradeflow@notifications.com';
    this.fromName = process.env.EMAIL_FROM_NAME || 'TradeFlow';
  }

  private async sendEmail(to: string, subject: string, html: string): Promise<void> {
    if (!this.apiKey) {
      console.warn('[EmailService] BREVO_API_KEY not set, skipping email');
      return;
    }

    const body = JSON.stringify({
      sender: { name: this.fromName, email: this.fromEmail },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    });

    return new Promise((resolve, reject) => {
      const req = https.request({
        hostname: 'api.brevo.com',
        path: '/v3/smtp/email',
        method: 'POST',
        headers: {
          'accept': 'application/json',
          'api-key': this.apiKey,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            console.log(`[EmailService] Email sent to ${to}: ${subject}`);
            resolve();
          } else {
            console.error(`[EmailService] Brevo API error (${res.statusCode}): ${data}`);
            resolve(); // Don't throw, just log
          }
        });
      });

      req.on('error', (err) => {
        console.error(`[EmailService] HTTP request error: ${err.message}`);
        resolve(); // Don't throw
      });

      req.write(body);
      req.end();
    });
  }

  /**
   * Reply to someone who forwarded an email to the TradeFlow address (routes/email-inbound.ts):
   * which Attività were created, or why none was.
   */
  async sendInboundTasksResult(
    to: string,
    lang: string,
    r: { subject: string; summary: string; tasks: { id: string; title: string; due_date: string | null }[]; error?: string; draftId?: string }
  ): Promise<void> {
    const T: Record<string, Record<string, string>> = {
      it: { prop: 'Attività proposte dalla tua email', review: 'Rivedi e crea', propHint: 'Niente è ancora stato creato: controlla le proposte, modificale e crea solo quelle che servono.', ok: 'Attività create dalla tua email', none: 'Nessuna attività creata', err: 'Non sono riuscito a leggere la tua email. Riprova o crea l\'attività da TradeFlow.', summary: 'Sintesi', open: 'Apri in TradeFlow', due: 'scadenza', email: 'Email' },
      en: { prop: 'Tasks proposed from your email', review: 'Review and create', propHint: 'Nothing has been created yet: check the proposals, edit them and create only the ones you need.', ok: 'Tasks created from your email', none: 'No task created', err: 'I could not read your email. Please try again or create the task in TradeFlow.', summary: 'Summary', open: 'Open in TradeFlow', due: 'due', email: 'Email' },
      zh: { prop: '根据您的邮件建议的任务', review: '查看并创建', propHint: '尚未创建任何任务：请检查建议，修改后只创建需要的任务。', ok: '已根据您的邮件创建任务', none: '未创建任务', err: '无法读取您的邮件。请重试，或在 TradeFlow 中创建任务。', summary: '摘要', open: '在 TradeFlow 中打开', due: '截止', email: '邮件' },
    };
    const t = T[lang] || T.it;
    const esc = (v: string) => String(v || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';
    const ok = r.tasks.length > 0;
    const draft = !!r.draftId;
    const title = draft ? t.prop : ok ? t.ok : t.none;
    const link = draft ? `${frontendUrl}/email-proposte/${r.draftId}` : `${frontendUrl}/tasks`;
    const rows = r.tasks.map(x => `
      <tr><td style="padding:10px 12px;border-bottom:1px solid #efe6df;">
        ${x.id ? `<a href="${frontendUrl}/todos/${x.id}" style="color:#6F303A;font-weight:600;text-decoration:none;">${esc(x.title)}</a>` : `<span style="color:#2b2420;font-weight:600;">${esc(x.title)}</span>`}
        ${x.due_date ? `<span style="color:#8a7a70;font-size:13px;"> · ${t.due} ${esc(x.due_date)}</span>` : ''}
      </td></tr>`).join('');
    const html = `
      <div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#2b2420;">
        <div style="background:#6F303A;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0;font-size:18px;font-weight:700;">
          ${title}
        </div>
        <div style="border:1px solid #efe6df;border-top:0;border-radius:0 0 12px 12px;padding:16px 20px;">
          <p style="margin:0 0 12px;color:#8a7a70;font-size:13px;">${t.email}: ${esc(r.subject)}</p>
          ${r.error ? `<p style="margin:0 0 12px;">${t.err}</p>` : ''}
          ${r.summary ? `<p style="margin:0 0 4px;font-size:12px;font-weight:700;text-transform:uppercase;color:#6B4A2E;">${t.summary}</p><p style="margin:0 0 14px;line-height:1.5;">${esc(r.summary)}</p>` : ''}
          ${ok ? `<table style="width:100%;border-collapse:collapse;background:#fbf8f5;border-radius:10px;">${rows}</table>` : ''}
          ${draft ? `<p style="margin:12px 0 0;color:#8a7a70;font-size:13px;">${t.propHint}</p>` : ''}
          <p style="margin:16px 0 0;"><a href="${link}" style="display:inline-block;background:#6F303A;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600;">${draft ? t.review : t.open}</a></p>
        </div>
      </div>`;
    try {
      await this.sendEmail(to, `${title}: ${r.subject}`.slice(0, 200), html);
    } catch (err: any) {
      console.error('[EmailService] inbound result email error:', err?.message || err);
    }
  }

  /** Reminder ("allarme") of a Da Fare, at the time the user set */
  async sendTodoAlarm(
    to: string,
    lang: string,
    r: { id: string; title: string; description?: string | null; due_date?: string | null; where?: string | null },
  ): Promise<void> {
    const T: Record<string, Record<string, string>> = {
      it: { head: 'Promemoria', due: 'Scadenza', open: 'Apri in TradeFlow' },
      en: { head: 'Reminder', due: 'Due', open: 'Open in TradeFlow' },
      zh: { head: '提醒', due: '截止日期', open: '在 TradeFlow 中打开' },
    };
    const t = T[lang] || T.it;
    const esc = (v: string) => String(v || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';
    const html = `
      <div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#2b2420;">
        <div style="background:#6F303A;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0;font-size:18px;font-weight:700;">⏰ ${t.head}</div>
        <div style="border:1px solid #efe6df;border-top:0;border-radius:0 0 12px 12px;padding:16px 20px;">
          <p style="margin:0 0 8px;font-size:17px;font-weight:700;">${esc(r.title)}</p>
          ${r.where ? `<p style="margin:0 0 8px;color:#8a7a70;font-size:13px;">${esc(r.where)}</p>` : ''}
          ${r.due_date ? `<p style="margin:0 0 8px;font-size:14px;"><strong>${t.due}:</strong> ${esc(r.due_date)}</p>` : ''}
          ${r.description ? `<p style="margin:0 0 8px;line-height:1.5;white-space:pre-line;">${esc(String(r.description).slice(0, 1500))}</p>` : ''}
          <p style="margin:16px 0 0;"><a href="${frontendUrl}/todos/${r.id}" style="display:inline-block;background:#6F303A;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600;">${t.open}</a></p>
        </div>
      </div>`;
    try {
      await this.sendEmail(to, `⏰ ${t.head}: ${r.title}`.slice(0, 200), html);
    } catch (err: any) {
      console.error('[EmailService] todo alarm email error:', err?.message || err);
    }
  }

  /**
   * Send task assignment notification email
   */
  async sendTaskAssignedEmail(
    assigneeEmail: string,
    assigneeName: string,
    task: {
      title: string;
      due_date: string;
      priority: number;
      client_name?: string;
      company_name?: string;
      assigned_by?: string;
    }
  ): Promise<void> {
    try {
      const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';
      const priorityStars = '★'.repeat(task.priority) + '☆'.repeat(3 - task.priority);
      const priorityLabel = task.priority === 3 ? 'High' : task.priority === 2 ? 'Medium' : 'Low';

      const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f6f9; margin: 0; padding: 0; }
    .container { max-width: 600px; margin: 20px auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #1a73e8, #0d47a1); color: #ffffff; padding: 24px 32px; }
    .header h1 { margin: 0; font-size: 22px; font-weight: 600; }
    .body { padding: 32px; }
    .greeting { font-size: 16px; color: #333; margin-bottom: 16px; }
    .task-card { background: #f8f9fa; border-left: 4px solid #1a73e8; border-radius: 4px; padding: 20px; margin: 20px 0; }
    .task-title { font-size: 18px; font-weight: 600; color: #1a237e; margin-bottom: 12px; }
    .task-detail { font-size: 14px; color: #555; margin: 8px 0; }
    .task-detail strong { color: #333; }
    .priority-stars { color: #f5a623; font-size: 16px; }
    .btn { display: inline-block; background: #1a73e8; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 6px; font-size: 14px; font-weight: 600; margin-top: 20px; }
    .footer { background: #f4f6f9; padding: 16px 32px; font-size: 12px; color: #999; text-align: center; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>New Task Assigned</h1>
    </div>
    <div class="body">
      <p class="greeting">Hi ${assigneeName},</p>
      <p class="greeting">A new task has been assigned to you:</p>
      <div class="task-card">
        <div class="task-title">${task.title}</div>
        <div class="task-detail"><strong>Due Date:</strong> ${task.due_date || 'Not set'}</div>
        <div class="task-detail"><strong>Priority:</strong> <span class="priority-stars">${priorityStars}</span> (${priorityLabel})</div>
        ${task.client_name ? `<div class="task-detail"><strong>Client:</strong> ${task.client_name}</div>` : ''}
        ${task.company_name ? `<div class="task-detail"><strong>Company:</strong> ${task.company_name}</div>` : ''}
        ${task.assigned_by ? `<div class="task-detail"><strong>Assigned by:</strong> ${task.assigned_by}</div>` : ''}
      </div>
      <a href="${frontendUrl}/tasks" class="btn">View Tasks</a>
    </div>
    <div class="footer">
      This is an automated notification from TradeFlow. Please do not reply to this email.
    </div>
  </div>
</body>
</html>`;

      await this.sendEmail(assigneeEmail, `New Task Assigned: ${task.title}`, html);
    } catch (error) {
      console.error(`[EmailService] Failed to send task assignment email to ${assigneeEmail}:`, (error as Error).message);
    }
  }

  /**
   * Send reminder for tasks due today / tomorrow
   */
  async sendTaskDueReminder(
    userEmail: string,
    userName: string,
    dueToday: any[],
    dueTomorrow: any[]
  ): Promise<void> {
    try {
      if (dueToday.length === 0 && dueTomorrow.length === 0) return;
      const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';

      const rows = (tasks: any[], color: string) => tasks.map(t => {
        const p = t.priority || 1;
        const stars = '★'.repeat(p) + '☆'.repeat(3 - p);
        const where = [t.client?.name, t.company?.name].filter(Boolean).join(' · ') || '-';
        return `<tr>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;border-left:4px solid ${color};">${t.title}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;color:#f5a623;">${stars}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${where}</td>
        </tr>`;
      }).join('');

      const section = (title: string, tasks: any[], color: string) => tasks.length === 0 ? '' : `
        <h2 style="font-size:17px;font-weight:600;color:${color};margin:24px 0 10px;">${title} (${tasks.length})</h2>
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          <tr>
            <th style="text-align:left;padding:8px 12px;background:#e8eaf6;">Task</th>
            <th style="text-align:left;padding:8px 12px;background:#e8eaf6;">Priority</th>
            <th style="text-align:left;padding:8px 12px;background:#e8eaf6;">Client / Company</th>
          </tr>
          ${rows(tasks, color)}
        </table>`;

      const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;background:#f4f6f9;margin:0;padding:0;">
  <div style="max-width:650px;margin:20px auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);">
    <div style="background:linear-gradient(135deg,#e65100,#bf360c);color:#fff;padding:24px 32px;">
      <h1 style="margin:0;font-size:22px;font-weight:600;">Tasks Due Soon</h1>
    </div>
    <div style="padding:32px;">
      <p style="font-size:16px;color:#333;">Hi ${userName},</p>
      <p style="font-size:14px;color:#555;">The following tasks assigned to you are about to expire:</p>
      ${section('Due today', dueToday, '#c62828')}
      ${section('Due tomorrow', dueTomorrow, '#e65100')}
      <a href="${frontendUrl}/tasks" style="display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;padding:12px 28px;border-radius:6px;font-size:14px;font-weight:600;margin-top:24px;">View Tasks</a>
    </div>
    <div style="background:#f4f6f9;padding:16px 32px;font-size:12px;color:#999;text-align:center;">
      This is an automated reminder from TradeFlow. Please do not reply to this email.
    </div>
  </div>
</body>
</html>`;

      const total = dueToday.length + dueTomorrow.length;
      const subject = dueToday.length > 0
        ? `${dueToday.length} task(s) due today`
        : `${total} task(s) due tomorrow`;
      await this.sendEmail(userEmail, `Reminder: ${subject}`, html);
    } catch (error) {
      console.error(`[EmailService] Failed to send due reminder to ${userEmail}:`, (error as Error).message);
    }
  }

  /**
   * Daily digest of all open tasks of all users (sent to a fixed address)
   */
  async sendDailyOpenTasksDigest(
    recipient: string,
    groups: { userName: string; tasks: any[] }[],
    today: string
  ): Promise<void> {
    try {
      const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';
      const fmtDate = (d: any) => {
        if (!d) return '-';
        const [y, m, day] = String(d).slice(0, 10).split('-');
        return `${day}/${m}/${y}`;
      };
      const total = groups.reduce((n, g) => n + g.tasks.length, 0);
      const overdueOf = (tasks: any[]) => tasks.filter(t => t.due_date && String(t.due_date).slice(0, 10) < today).length;
      const totalOverdue = groups.reduce((n, g) => n + overdueOf(g.tasks), 0);

      const sections = groups.map(g => {
        const rows = g.tasks.map(t => {
          const due = t.due_date ? String(t.due_date).slice(0, 10) : null;
          const overdue = due !== null && due < today;
          const dueToday = due === today;
          const style = overdue ? 'color:#d32f2f;' : dueToday ? 'color:#e65100;' : '';
          const p = t.priority || 1;
          const stars = '★'.repeat(p) + '☆'.repeat(3 - p);
          const status = 'Open';
          const where = [t.client?.name, t.company?.name].filter(Boolean).join(' · ') || '-';
          const flag = overdue ? ' (OVERDUE)' : dueToday ? ' (TODAY)' : '';
          return `<tr style="${style}">
            <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${t.title}${flag}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;white-space:nowrap;">${fmtDate(t.due_date)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;color:#f5a623;">${stars}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${status}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${where}</td>
          </tr>`;
        }).join('');
        const od = overdueOf(g.tasks);
        return `
          <div style="margin:20px 0;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden;">
            <div style="background:#e8eaf6;padding:12px 16px;font-size:16px;font-weight:600;color:#1a237e;">
              ${g.userName}
              <span style="float:right;font-size:13px;font-weight:400;color:#555;">${g.tasks.length} open · <span style="color:${od > 0 ? '#d32f2f' : '#555'}">${od} overdue</span></span>
            </div>
            <table style="width:100%;border-collapse:collapse;">
              <tr>
                <th style="text-align:left;padding:6px 10px;background:#f5f5f5;font-size:12px;">Task</th>
                <th style="text-align:left;padding:6px 10px;background:#f5f5f5;font-size:12px;">Due</th>
                <th style="text-align:left;padding:6px 10px;background:#f5f5f5;font-size:12px;">Priority</th>
                <th style="text-align:left;padding:6px 10px;background:#f5f5f5;font-size:12px;">Status</th>
                <th style="text-align:left;padding:6px 10px;background:#f5f5f5;font-size:12px;">Client / Company</th>
              </tr>
              ${rows}
            </table>
          </div>`;
      }).join('');

      const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;background:#f4f6f9;margin:0;padding:0;">
  <div style="max-width:800px;margin:20px auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);">
    <div style="background:linear-gradient(135deg,#1a237e,#0d47a1);color:#fff;padding:24px 32px;">
      <h1 style="margin:0;font-size:22px;">Daily Open Tasks</h1>
    </div>
    <div style="padding:32px;">
      <p style="font-size:14px;color:#555;">Open tasks of all users as of ${fmtDate(today)}:</p>
      <div style="display:flex;gap:16px;margin:16px 0;">
        <div style="background:#fff3e0;border-radius:6px;padding:16px;flex:1;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#e65100;">${total}</div>
          <div style="font-size:12px;color:#555;margin-top:4px;">Open</div>
        </div>
        <div style="background:#ffebee;border-radius:6px;padding:16px;flex:1;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#c62828;">${totalOverdue}</div>
          <div style="font-size:12px;color:#555;margin-top:4px;">Overdue</div>
        </div>
      </div>
      ${sections || '<p style="color:#999;font-size:14px;">No open tasks.</p>'}
      <a href="${frontendUrl}/tasks" style="display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;padding:12px 28px;border-radius:6px;font-size:14px;font-weight:600;margin-top:20px;">View Tasks</a>
    </div>
    <div style="background:#f4f6f9;padding:16px 32px;font-size:12px;color:#999;text-align:center;">
      TradeFlow - Daily Open Tasks
    </div>
  </div>
</body>
</html>`;

      await this.sendEmail(recipient, `Daily Open Tasks - ${fmtDate(today)} (${total} open, ${totalOverdue} overdue)`, html);
    } catch (error) {
      console.error(`[EmailService] Failed to send daily open-tasks digest to ${recipient}:`, (error as Error).message);
    }
  }

  /**
   * Send weekly task summary email
   */
  async sendWeeklyTaskSummary(
    userEmail: string,
    userName: string,
    completedTasks: any[],
    pendingTasks: any[]
  ): Promise<void> {
    try {
      const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';
      const today = new Date();
      const dateStr = today.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

      const completedRows = completedTasks.length > 0
        ? completedTasks.map(t => `
          <tr>
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;">${t.title}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;">${t.updated_at ? new Date(t.updated_at).toLocaleDateString() : '-'}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;">${t.client?.name || '-'}</td>
          </tr>`).join('')
        : '<tr><td colspan="3" style="padding: 16px; text-align: center; color: #999;">No tasks completed this week</td></tr>';

      const pendingRows = pendingTasks.length > 0
        ? pendingTasks.map(t => {
          const isOverdue = t.due_date && new Date(t.due_date) < today;
          const rowColor = isOverdue ? 'color: #d32f2f;' : '';
          const priorityStars = '★'.repeat(t.priority || 1) + '☆'.repeat(3 - (t.priority || 1));
          const statusLabel = 'Open';
          return `
          <tr style="${rowColor}">
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;">${t.title}${isOverdue ? ' (OVERDUE)' : ''}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;">${t.due_date ? new Date(t.due_date).toLocaleDateString() : 'Not set'}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;"><span style="color: #f5a623;">${priorityStars}</span></td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;">${t.client?.name || '-'}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #eee;">${statusLabel}</td>
          </tr>`;
        }).join('')
        : '<tr><td colspan="5" style="padding: 16px; text-align: center; color: #999;">No pending tasks</td></tr>';

      const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f6f9; margin: 0; padding: 0; }
    .container { max-width: 700px; margin: 20px auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #1a73e8, #0d47a1); color: #ffffff; padding: 24px 32px; }
    .header h1 { margin: 0; font-size: 22px; font-weight: 600; }
    .body { padding: 32px; }
    .greeting { font-size: 16px; color: #333; margin-bottom: 16px; }
    .section-title { font-size: 18px; font-weight: 600; color: #1a237e; margin: 24px 0 12px; border-bottom: 2px solid #e8eaf6; padding-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th { background: #e8eaf6; color: #333; padding: 10px 12px; text-align: left; font-weight: 600; }
    .btn { display: inline-block; background: #1a73e8; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 6px; font-size: 14px; font-weight: 600; margin-top: 20px; }
    .footer { background: #f4f6f9; padding: 16px 32px; font-size: 12px; color: #999; text-align: center; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Weekly Task Summary</h1>
    </div>
    <div class="body">
      <p class="greeting">Hi ${userName},</p>
      <p class="greeting">Here is your weekly task summary for ${dateStr}:</p>

      <div style="display: flex; gap: 16px; margin: 16px 0;">
        <div style="background: #e8f5e9; border-radius: 6px; padding: 16px; flex: 1; text-align: center;">
          <div style="font-size: 28px; font-weight: 700; color: #2e7d32;">${completedTasks.length}</div>
          <div style="font-size: 12px; color: #555; margin-top: 4px;">Completed</div>
        </div>
        <div style="background: #fff3e0; border-radius: 6px; padding: 16px; flex: 1; text-align: center;">
          <div style="font-size: 28px; font-weight: 700; color: #e65100;">${pendingTasks.length}</div>
          <div style="font-size: 12px; color: #555; margin-top: 4px;">Pending</div>
        </div>
        <div style="background: #ffebee; border-radius: 6px; padding: 16px; flex: 1; text-align: center;">
          <div style="font-size: 28px; font-weight: 700; color: #c62828;">${pendingTasks.filter(t => t.due_date && new Date(t.due_date) < today).length}</div>
          <div style="font-size: 12px; color: #555; margin-top: 4px;">Overdue</div>
        </div>
      </div>

      <h2 class="section-title">Completed This Week</h2>
      <table>
        <thead>
          <tr>
            <th>Task</th>
            <th>Completed</th>
            <th>Client</th>
          </tr>
        </thead>
        <tbody>
          ${completedRows}
        </tbody>
      </table>

      <h2 class="section-title">Pending Tasks</h2>
      <table>
        <thead>
          <tr>
            <th>Task</th>
            <th>Due Date</th>
            <th>Priority</th>
            <th>Client</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${pendingRows}
        </tbody>
      </table>

      <a href="${frontendUrl}/tasks" class="btn">View All Tasks</a>
    </div>
    <div class="footer">
      This is an automated weekly summary from TradeFlow. Please do not reply to this email.
    </div>
  </div>
</body>
</html>`;

      await this.sendEmail(userEmail, `Weekly Task Summary - ${dateStr}`, html);
    } catch (error) {
      console.error(`[EmailService] Failed to send weekly summary email to ${userEmail}:`, (error as Error).message);
    }
  }

  /**
   * Send global team summary to master_admin (all users' tasks)
   */
  async sendTeamWeeklySummary(
    adminEmail: string,
    adminName: string,
    userSummaries: { userName: string; completed: any[]; pending: any[]; overdue: number }[]
  ): Promise<void> {
    try {
      const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';
      const today = new Date();
      const dateStr = today.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

      const totalCompleted = userSummaries.reduce((s, u) => s + u.completed.length, 0);
      const totalPending = userSummaries.reduce((s, u) => s + u.pending.length, 0);
      const totalOverdue = userSummaries.reduce((s, u) => s + u.overdue, 0);

      const userSections = userSummaries.map(u => {
        const completedRows = u.completed.length > 0
          ? u.completed.map(t => `<tr>
              <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${t.title}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${t.client?.name || '-'}</td>
            </tr>`).join('')
          : '';

        const pendingRows = u.pending.length > 0
          ? u.pending.map(t => {
              const isOverdue = t.due_date && new Date(t.due_date) < today;
              const style = isOverdue ? 'color:#d32f2f;' : '';
              const stars = '★'.repeat(t.priority || 1) + '☆'.repeat(3 - (t.priority || 1));
              return `<tr style="${style}">
                <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${t.title}${isOverdue ? ' (OVERDUE)' : ''}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${t.due_date ? new Date(t.due_date).toLocaleDateString() : '-'}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;color:#f5a623;">${stars}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:13px;">${t.client?.name || '-'}</td>
              </tr>`;
            }).join('')
          : '';

        return `
          <div style="margin:20px 0;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden;">
            <div style="background:#e8eaf6;padding:12px 16px;font-size:16px;font-weight:600;color:#1a237e;">
              ${u.userName}
              <span style="float:right;font-size:13px;font-weight:400;color:#555;">
                ${u.completed.length} completed · ${u.pending.length} pending · <span style="color:${u.overdue > 0 ? '#d32f2f' : '#555'}">${u.overdue} overdue</span>
              </span>
            </div>
            <div style="padding:12px 16px;">
              ${completedRows ? `<div style="font-size:13px;font-weight:600;color:#2e7d32;margin-bottom:6px;">Completed</div>
                <table style="width:100%;border-collapse:collapse;margin-bottom:12px;">
                  <tr><th style="text-align:left;padding:6px 10px;background:#f1f8e9;font-size:12px;">Task</th><th style="text-align:left;padding:6px 10px;background:#f1f8e9;font-size:12px;">Client</th></tr>
                  ${completedRows}
                </table>` : ''}
              ${pendingRows ? `<div style="font-size:13px;font-weight:600;color:#e65100;margin-bottom:6px;">Pending</div>
                <table style="width:100%;border-collapse:collapse;">
                  <tr><th style="text-align:left;padding:6px 10px;background:#fff3e0;font-size:12px;">Task</th><th style="text-align:left;padding:6px 10px;background:#fff3e0;font-size:12px;">Due</th><th style="text-align:left;padding:6px 10px;background:#fff3e0;font-size:12px;">Priority</th><th style="text-align:left;padding:6px 10px;background:#fff3e0;font-size:12px;">Client</th></tr>
                  ${pendingRows}
                </table>` : ''}
              ${!completedRows && !pendingRows ? '<p style="color:#999;font-size:13px;">No tasks</p>' : ''}
            </div>
          </div>`;
      }).join('');

      const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;background:#f4f6f9;margin:0;padding:0;">
  <div style="max-width:800px;margin:20px auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);">
    <div style="background:linear-gradient(135deg,#1a237e,#0d47a1);color:#fff;padding:24px 32px;">
      <h1 style="margin:0;font-size:22px;">Team Weekly Summary</h1>
    </div>
    <div style="padding:32px;">
      <p style="font-size:16px;color:#333;">Hi ${adminName},</p>
      <p style="font-size:14px;color:#555;">Here is the team task overview for ${dateStr}:</p>

      <div style="display:flex;gap:16px;margin:16px 0;">
        <div style="background:#e8f5e9;border-radius:6px;padding:16px;flex:1;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#2e7d32;">${totalCompleted}</div>
          <div style="font-size:12px;color:#555;margin-top:4px;">Total Completed</div>
        </div>
        <div style="background:#fff3e0;border-radius:6px;padding:16px;flex:1;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#e65100;">${totalPending}</div>
          <div style="font-size:12px;color:#555;margin-top:4px;">Total Pending</div>
        </div>
        <div style="background:#ffebee;border-radius:6px;padding:16px;flex:1;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#c62828;">${totalOverdue}</div>
          <div style="font-size:12px;color:#555;margin-top:4px;">Total Overdue</div>
        </div>
      </div>

      ${userSections}

      <a href="${frontendUrl}/statistics" style="display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;padding:12px 28px;border-radius:6px;font-size:14px;font-weight:600;margin-top:20px;">View Statistics</a>
    </div>
    <div style="background:#f4f6f9;padding:16px 32px;font-size:12px;color:#999;text-align:center;">
      TradeFlow - Team Weekly Summary
    </div>
  </div>
</body>
</html>`;

      await this.sendEmail(adminEmail, `Team Weekly Summary - ${dateStr}`, html);
    } catch (error) {
      console.error(`[EmailService] Failed to send team summary to ${adminEmail}:`, (error as Error).message);
    }
  }
}
