/**
 * Da Fare offline (step 2): a change to a task made without network is applied to the
 * local copy (IndexedDB store "todos") so the list shows it at once; the request itself
 * waits in the sync queue and is sent when the network is back (the last change wins).
 * Attachments, the original email and the email proposals still need the network.
 */
import { offlineDB } from './offlineDB';

const STORE = 'todos';

/** Which task requests can be made offline (queued): the task itself and its developments. */
export const isQueueableTodoWrite = (url: string) => {
  const path = url.split('?')[0];
  return /\/todos(\/[^/]+)?$/.test(path) || /\/todos\/[^/]+\/updates(\/[^/]+)?$/.test(path);
};

/** Task requests that always need the server (attachments, exports, email). */
export const isOnlineOnlyWrite = (url: string) => /\/(todos|email-tasks)(\/|$|\?)/.test(url) && !isQueueableTodoWrite(url);

const currentUser = (): { id: string; name: string } | null => {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return u?.id ? { id: u.id, name: u.name || '' } : null;
  } catch { return null; }
};

const findName = async (store: string, id: string): Promise<{ id: string; name: string } | null> => {
  if (!id) return null;
  try {
    const all = await offlineDB.getData(store);
    const x = all.find((i: any) => i.id === id);
    return x ? { id: x.id, name: x.name || '' } : null;
  } catch { return null; }
};

const getTodo = async (id: string): Promise<any | null> => {
  const all = await offlineDB.getData(STORE);
  return all.find((t: any) => t.id === id) || null;
};

/** API body (camelCase) → fields of the task record (snake_case), with names for the list. */
const applyBody = async (todo: any, body: any) => {
  const set = (field: string, value: any) => { if (value !== undefined) todo[field] = value === '' ? null : value; };
  set('title', body.title);
  set('description', body.description);
  set('priority', body.priority);
  set('category', body.category);
  set('visit_report_id', body.visitReportId);
  set('visit_id', body.visitId);
  set('claim_id', body.claimId);
  set('company_visit_id', body.companyVisitId);
  set('opportunity_id', body.opportunityId);
  set('source_email_id', body.sourceEmailId);
  set('reminder_at', body.reminderAt);
  set('calendar_id', body.calendarId);
  if ('dueDate' in body) todo.due_date = body.dueDate ? String(body.dueDate).slice(0, 10) : null;
  if (body.clientId !== undefined) {
    todo.client_id = body.clientId || null;
    todo.client = await findName('clients', body.clientId);
  }
  if (body.companyId !== undefined) {
    todo.company_id = body.companyId || null;
    todo.company = await findName('companies', body.companyId);
  }
  if (body.assignedToUserId !== undefined) {
    todo.assigned_to_user_id = body.assignedToUserId || null;
    const me = currentUser();
    todo.assigned_to_user = me && me.id === body.assignedToUserId ? me : await findName('users', body.assignedToUserId);
  }
  if (body.status !== undefined) {
    const closing = body.status === 'done' || body.status === 'completed';
    const wasClosed = todo.status === 'done' || todo.status === 'completed';
    todo.status = body.status;
    if (closing && !wasClosed) {
      const me = currentUser();
      todo.completed_at = new Date().toISOString();
      todo.completed_by_user_id = me?.id || null;
      todo.completed_by_user = me;
    } else if (!closing) {
      todo.completed_at = null;
      todo.completed_by_user_id = null;
      todo.completed_by_user = null;
    }
  }
  todo.updated_at = new Date().toISOString();
};

/**
 * Applies an offline task change to the local copy and returns what the API would answer.
 * path: the request URL (base URL allowed). Returns null when it does not apply.
 */
export async function applyOfflineTodoWrite(method: string, path: string, body: any, tempId?: string): Promise<any | null> {
  const clean = path.split('?')[0].replace(/^.*?(\/todos)/, '$1');
  const parts = clean.split('/').filter(Boolean); // ['todos', id?, 'updates'?, updId?]
  const m = method.toUpperCase();
  const now = new Date().toISOString();
  const me = currentUser();

  // The task itself
  if (parts.length === 1 && m === 'POST') {
    const todo: any = {
      id: tempId, status: 'todo', priority: 1, category: 'work', created_at: now,
      created_by_user_id: me?.id || null, created_by_user: me, updates: [], attachments: [],
    };
    await applyBody(todo, body || {});
    await offlineDB.upsertData(STORE, { ...todo, sync_status: 'pending' });
    return todo;
  }
  if (parts.length === 2 && (m === 'PUT' || m === 'PATCH')) {
    const todo = await getTodo(parts[1]);
    if (!todo) return null;
    await applyBody(todo, body || {});
    await offlineDB.upsertData(STORE, { ...todo, sync_status: 'pending' });
    return todo;
  }
  if (parts.length === 2 && m === 'DELETE') {
    const all = await offlineDB.getData(STORE);
    await offlineDB.saveData(STORE, all.filter((t: any) => t.id !== parts[1]));
    return { message: 'Deletion queued' };
  }

  // Developments (sviluppi) of a task, kept inside the task record
  if (parts[2] === 'updates') {
    const todo = await getTodo(parts[1]);
    if (!todo) return null;
    const updates: any[] = Array.isArray(todo.updates) ? [...todo.updates] : [];
    let result: any = { message: 'ok' };
    if (parts.length === 3 && m === 'POST') {
      result = {
        id: tempId, todo_id: todo.id, date: body?.date, text: body?.text, created_at: now,
        created_by_user_id: me?.id || null, created_by_user: me,
      };
      updates.push(result);
    } else if (parts.length === 4 && (m === 'PUT' || m === 'PATCH')) {
      const i = updates.findIndex(u => u.id === parts[3]);
      if (i >= 0) { updates[i] = { ...updates[i], ...(body || {}) }; result = updates[i]; }
    } else if (parts.length === 4 && m === 'DELETE') {
      const i = updates.findIndex(u => u.id === parts[3]);
      if (i >= 0) updates.splice(i, 1);
    } else {
      return null;
    }
    await offlineDB.upsertData(STORE, { ...todo, updates, sync_status: 'pending' });
    return result;
  }
  return null;
}

/** Developments of a task from the local copy (offline). */
export async function getOfflineTodoUpdates(path: string): Promise<any[] | null> {
  const m = path.split('?')[0].match(/\/todos\/([^/]+)\/updates$/);
  if (!m) return null;
  const todo = await getTodo(m[1]);
  return todo ? (todo.updates || []) : null;
}

/** How many task changes are waiting to be sent. */
export async function countPendingTodoWrites(): Promise<number> {
  try {
    const queue = await offlineDB.getSyncQueue();
    return queue.filter((q: any) => isQueueableTodoWrite(String(q.url || ''))).length;
  } catch { return 0; }
}
