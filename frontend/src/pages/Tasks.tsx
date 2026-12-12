import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SearchSelect } from '../components/SearchSelect';
import { fmtDay } from '../components/TodoUpdatesPanel';
import { EmailSource, openEmailInOutlook, outlookReasonText } from '../components/EmailSource';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { TodoItem, Client, Company, User } from '../types';
import axios from 'axios';
import { config } from '../config';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/ProjectDetail.css';
import '../styles/restyle/ListChrome.css';
import '../styles/Tasks.css';
import '../styles/DaFare.css';
import { useT, tr } from '../i18n';
import { isAttivitaApp } from '../utils/appMode';
import { useServerOffline } from '../hooks/useServerOffline';
import { DaFareOfflineNotice } from '../components/DaFareOfflineNotice';

const API_BASE_URL = config.API_BASE_URL;

// ---- Status helpers ----
// Only two states: open or closed (old "in progress"/"waiting" count as open).
type TaskStatus = 'todo' | 'completed';

const STATUS_LABEL: Record<TaskStatus, string> = { todo: 'Aperta', completed: 'Chiusa' };

const normalizeStatus = (s: string): TaskStatus => (s === 'done' || s === 'completed' ? 'completed' : 'todo');

const statusToApi = (s: TaskStatus): string => (s === 'completed' ? 'done' : s);
const isDone = (t: TodoItem) => normalizeStatus(t.status) === 'completed';

// ---- Date helpers (days as YYYY-MM-DD, local time) ----
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayKey = () => dayKey(new Date());
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return dayKey(d); };
const dueKey = (t: TodoItem) => (t.due_date ? String(t.due_date).slice(0, 10) : '');
const shortDate = (s?: string | null) => {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' });
};
const keyToShort = (k: string) => (k ? `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(2, 4)}` : '');

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '–';
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.substring(0, 2).toUpperCase();
};

// ---- Views: smart tiles (like Reminders' Today / Scheduled / All…) and lists ----
type SmartId = 'today' | 'scheduled' | 'all' | 'overdue' | 'urgent' | 'completed';
type ListId = 'work' | 'personal' | 'architectural_lines' | 'email' | 'mine' | 'byme';
type View = { kind: 'smart'; id: SmartId } | { kind: 'list'; id: ListId } | { kind: 'user'; id: string };

const SMART: { id: SmartId; label: string; color: string; icon: React.ReactNode }[] = [
  { id: 'today', label: 'Oggi', color: 'var(--pantone-tibetan-red, #6F303A)',
    icon: <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="16" y1="2" x2="16" y2="6"/></svg> },
  { id: 'scheduled', label: 'Programmate', color: 'var(--pantone-spice-route, #AF6047)',
    icon: <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><circle cx="8" cy="13.5" r=".6"/><circle cx="12" cy="13.5" r=".6"/><circle cx="16" cy="13.5" r=".6"/><circle cx="8" cy="17" r=".6"/><circle cx="12" cy="17" r=".6"/></svg> },
  { id: 'all', label: 'Tutte', color: 'var(--pantone-tigers-eye, #937D64)',
    icon: <svg viewBox="0 0 24 24"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg> },
  { id: 'overdue', label: 'Scadute', color: '#B5484F',
    icon: <svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><polyline points="12 9 12 13 14.5 14.5"/><line x1="4" y1="4" x2="7" y2="2"/><line x1="20" y1="4" x2="17" y2="2"/></svg> },
  { id: 'urgent', label: 'Urgenti', color: 'var(--pantone-sudan-brown, #A46F37)',
    icon: <svg viewBox="0 0 24 24"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg> },
  { id: 'completed', label: 'Completate', color: 'var(--pantone-palm, #B0AF6A)',
    icon: <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> },
];

const LIST_COLOR: Record<ListId, string> = {
  work: 'var(--pantone-tibetan-red, #6F303A)',
  personal: 'var(--pantone-spice-route, #AF6047)',
  architectural_lines: 'var(--pantone-tigers-eye, #937D64)',
  email: '#5f9ea2',
  mine: 'var(--pantone-sudan-brown, #A46F37)',
  byme: 'var(--pantone-palm, #B0AF6A)',
};

// ---- Component ----
export const Tasks: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';
  const isStefano = !!(user?.name?.includes('Stefano') || user?.name?.includes('Bozzarelli'));
  const [highlightId, setHighlightId] = useState<string | null>(null);
  // Offline: the tasks of the last update are shown, changes only online
  const offline = useServerOffline();
  const ONLY_ONLINE = tr('Disponibile solo online');
  const blockOffline = () => { if (offline) { setError(tr('Sei offline: questa funzione è disponibile solo online.')); return true; } return false; };
  const SAVED_OFFLINE = tr('Salvata sul dispositivo: verrà inviata appena torni online');

  // Data
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  // View and filters
  const [view, setView] = useState<View>({ kind: 'smart', id: 'all' });
  const [showCompleted, setShowCompleted] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [assignedToUserId, setAssignedToUserId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [localSearch, setLocalSearch] = useState('');
  const [sortBy, setSortBy] = useState<'due_date' | 'priority'>('due_date');

  // NLP search
  const [nlpQuery, setNlpQuery] = useState('');
  const [nlpResults, setNlpResults] = useState<TodoItem[] | null>(null);
  const [nlpSearching, setNlpSearching] = useState(false);

  // UI
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [exporting, setExporting] = useState(false);
  const [openMoreId, setOpenMoreId] = useState<string | null>(null);
  const [emailTodo, setEmailTodo] = useState<TodoItem | null>(null);
  const [dueEditId, setDueEditId] = useState<string | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const dueRef = useRef<HTMLDivElement>(null);

  // Emails forwarded to TradeFlow whose proposals still wait for a review
  const [emailDrafts, setEmailDrafts] = useState(0);
  useEffect(() => { apiService.getEmailDrafts().then(r => setEmailDrafts(r.length)).catch(() => setEmailDrafts(0)); }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (openMoreId && moreRef.current && !moreRef.current.contains(e.target as Node)) setOpenMoreId(null);
      if (dueEditId && dueRef.current && !dueRef.current.contains(e.target as Node)) setDueEditId(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [openMoreId, dueEditId]);

  useEffect(() => {
    if (success) {
      const tm = setTimeout(() => setSuccess(''), 4000);
      return () => clearTimeout(tm);
    }
  }, [success]);

  // Highlight a task from the URL (?highlight=id)
  useEffect(() => {
    const hId = searchParams.get('highlight');
    if (hId) {
      setHighlightId(hId);
      setClientId(''); setCompanyId(''); setAssignedToUserId(''); setStatusFilter('');
      setView({ kind: 'smart', id: 'all' });
      setShowCompleted(true);
      const tm = setTimeout(() => setHighlightId(null), 5000);
      return () => clearTimeout(tm);
    }
  }, [searchParams]);

  useEffect(() => {
    if (highlightId && todos.length > 0) {
      setTimeout(() => {
        document.getElementById(`task-row-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 300);
    }
  }, [highlightId, todos]);

  // ---- Data loading ----
  useEffect(() => { loadData(); }, []);
  useEffect(() => { loadTodos(); }, [clientId, companyId, assignedToUserId]);
  // Back online: the changes made offline are sent first (sync), then fresh data from the server
  const wasOffline = useRef(offline);
  useEffect(() => {
    if (wasOffline.current && !offline) {
      setError('');
      apiService.getEmailDrafts().then(r => setEmailDrafts(r.length)).catch(() => {});
    }
    wasOffline.current = offline;
  }, [offline]);
  useEffect(() => {
    const reload = () => loadTodos();
    window.addEventListener('sync:end', reload);
    window.addEventListener('app:queue-changed', reload);
    return () => { window.removeEventListener('sync:end', reload); window.removeEventListener('app:queue-changed', reload); };
  }, [clientId, companyId, assignedToUserId, isAdmin]);

  const loadData = async () => {
    try {
      setLoading(true);
      try { const r = await apiService.getClients(); if (r.success && r.data) setClients(r.data); } catch {}
      try { const r = await apiService.getCompanies(); if (r.success && r.data) setCompanies(r.data); } catch {}
      try { const r = await apiService.getUsers(); if (r.success && r.data) setUsers(r.data); } catch {}
      await loadTodos();
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  const loadTodos = async () => {
    try {
      const filters: any = {};
      if (clientId) filters.clientId = clientId;
      if (companyId) filters.companyId = companyId;
      if (assignedToUserId) filters.assignedToUserId = assignedToUserId;
      const response = isAdmin ? await apiService.getTodos(filters) : await apiService.getMyTodos(filters);
      if (response.success) {
        const data = Array.isArray(response.data) ? response.data : [];
        setTodos(data.map((x: any) => ({ ...x, status: normalizeStatus(x.status) })));
        setNlpResults(null);
      }
    } catch {
      setError(tr('Errore nel caricamento delle attività'));
    }
  };

  // ---- Actions ----
  const handleStatusChange = async (todoId: string, newStatus: TaskStatus) => {
    setOpenMoreId(null);
    try {
      const closing = newStatus === 'completed';
      const patch = (x: TodoItem): TodoItem => (x.id === todoId ? {
        ...x, status: statusToApi(newStatus) as any,
        completed_at: closing ? new Date().toISOString() : null,
        completed_by_user_id: closing ? user?.id || null : null,
        completed_by_user: closing && user ? { id: user.id, name: user.name } : null,
      } : x);
      setTodos(prev => prev.map(patch));
      setNlpResults(prev => prev && prev.map(patch));
      const res: any = await apiService.updateTodo(todoId, { status: statusToApi(newStatus) });
      setSuccess(res?.offline ? SAVED_OFFLINE : newStatus === 'completed' ? tr('Chiusa') : tr('Riaperta'));
    } catch {
      setError(tr("Errore nell'aggiornamento dello stato"));
      loadTodos();
    }
  };

  /** Quick change of the due date from the list (null removes it). */
  const handleDueChange = async (todoId: string, due: string | null) => {
    setDueEditId(null);
    const patch = (x: TodoItem) => (x.id === todoId ? { ...x, due_date: due || undefined } : x);
    setTodos(prev => prev.map(patch));
    setNlpResults(prev => prev && prev.map(patch));
    try {
      const res: any = await apiService.updateTodo(todoId, { dueDate: due });
      setSuccess(res?.offline ? SAVED_OFFLINE : due ? tr('Scadenza aggiornata') : tr('Scadenza tolta'));
    } catch {
      setError(tr("Errore nell'aggiornamento della scadenza"));
      loadTodos();
    }
  };

  const openInOutlook = async (emailId: string) => {
    const reason = await openEmailInOutlook(emailId);
    if (reason) setError(outlookReasonText(reason));
  };

  const handleDelete = async (todoId: string) => {
    setOpenMoreId(null);
    if (!window.confirm(tr('Eliminare questa attività?'))) return;
    try {
      const res: any = await apiService.deleteTodo(todoId);
      setSuccess(res?.offline ? SAVED_OFFLINE : tr('Attività eliminata'));
      if (emailTodo?.id === todoId) setEmailTodo(null);
      loadTodos();
    } catch {
      setError(tr("Errore nell'eliminazione dell'attività"));
    }
  };

  const handleNlpSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlpQuery.trim() || blockOffline()) return;
    try {
      setNlpSearching(true);
      const token = localStorage.getItem('token');
      const res = await axios.post(`${API_BASE_URL}/search/todos`, { query: nlpQuery }, { headers: { Authorization: `Bearer ${token}` } });
      if (res.data.success) {
        setNlpResults((res.data.data || []).map((x: any) => ({ ...x, status: normalizeStatus(x.status) })));
        setView({ kind: 'smart', id: 'all' });
        setShowCompleted(true);
      }
    } catch {
      setError(tr('Ricerca non riuscita'));
    } finally {
      setNlpSearching(false);
    }
  };

  const clearNlpSearch = () => { setNlpQuery(''); setNlpResults(null); };

  const handleExport = async (format: 'pdf' | 'excel') => {
    if (blockOffline()) return;
    setExporting(true);
    try {
      const filters: any = {};
      if (clientId) filters.clientId = clientId;
      if (companyId) filters.companyId = companyId;
      if (assignedToUserId) filters.assignedToUserId = assignedToUserId;
      if (statusFilter) filters.status = statusToApi(statusFilter as TaskStatus);
      if (view.kind === 'smart' && view.id === 'overdue') filters.overdue = true;
      const blob = format === 'pdf' ? await apiService.exportTasksPdf(filters) : await apiService.exportTasksExcel(filters);
      downloadBlob(blob, `da-fare-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- Computed data ----
  const getClientName = useCallback((id: string) => clients.find(c => c.id === id)?.name || '', [clients]);
  const getCompanyName = useCallback((id: string) => companies.find(c => c.id === id)?.name || '', [companies]);
  const getUserName = useCallback((id: string) => users.find(u => u.id === id)?.name || '', [users]);

  /** Does the task belong to the view? (completed tasks are handled apart) */
  const inView = useCallback((x: TodoItem, v: View): boolean => {
    const due = dueKey(x);
    const today = todayKey();
    if (v.kind === 'smart') {
      switch (v.id) {
        case 'today': return due === today;
        case 'scheduled': return !!due;
        case 'overdue': return !!due && due < today;
        case 'urgent': return (x.priority || 1) >= 3;
        default: return true;
      }
    }
    if (v.kind === 'user') return x.assigned_to_user_id === v.id;
    switch (v.id) {
      case 'work': return !x.category || x.category === 'work';
      case 'personal': return x.category === 'personal';
      case 'architectural_lines': return x.category === 'architectural_lines';
      case 'email': return !!x.source_email_id;
      case 'mine': return x.assigned_to_user_id === user?.id;
      case 'byme': return x.created_by_user_id === user?.id && x.assigned_to_user_id !== user?.id;
    }
    return true;
  }, [user?.id]);

  const countOpen = useCallback((v: View) => todos.filter(x => !isDone(x) && inView(x, v)).length, [todos, inView]);
  const completedCount = useMemo(() => todos.filter(isDone).length, [todos]);

  const matchesSearch = useCallback((x: TodoItem) => {
    if (!localSearch.trim()) return true;
    const q = localSearch.toLowerCase();
    const hay = [
      x.title, x.description, x.client?.name, x.company?.name, getClientName(x.client_id), getCompanyName(x.company_id),
      getUserName(x.assigned_to_user_id), x.source_email?.subject, ...(x.updates || []).map(u => u.text),
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  }, [localSearch, getClientName, getCompanyName, getUserName]);

  const isCompletedView = view.kind === 'smart' && view.id === 'completed';

  const visible = useMemo(() => {
    let list = nlpResults !== null ? nlpResults : todos;
    if (statusFilter) list = list.filter(x => normalizeStatus(x.status) === statusFilter);
    if (isCompletedView) list = list.filter(isDone);
    else list = list.filter(x => inView(x, view) && (showCompleted || statusFilter === 'completed' || !isDone(x)));
    list = list.filter(matchesSearch);
    return [...list].sort((a, b) => {
      if (isCompletedView) return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
      const d = Number(isDone(a)) - Number(isDone(b));
      if (d) return d;
      if (sortBy === 'priority') {
        const p = (b.priority || 1) - (a.priority || 1);
        if (p) return p;
      }
      const da = dueKey(a) || '9999', db = dueKey(b) || '9999';
      return da.localeCompare(db) || String(a.created_at).localeCompare(String(b.created_at));
    });
  }, [todos, nlpResults, statusFilter, isCompletedView, inView, view, showCompleted, matchesSearch, sortBy]);

  /** Sections by date (Scadute / Oggi / Domani / Prossime / Senza scadenza / Completate), when sorted by date. */
  const sections = useMemo(() => {
    const grouped = sortBy === 'due_date' && !isCompletedView && !(view.kind === 'smart' && (view.id === 'today' || view.id === 'overdue'));
    if (!grouped) return [{ key: 'all', label: '', items: visible }];
    const today = todayKey(), tomorrow = addDays(1);
    const order: [string, string][] = [['overdue', 'Scadute'], ['today', 'Oggi'], ['tomorrow', 'Domani'], ['next', 'Prossime'], ['nodate', 'Senza scadenza'], ['done', 'Completate']];
    const map: Record<string, TodoItem[]> = {};
    for (const x of visible) {
      const due = dueKey(x);
      const k = isDone(x) ? 'done' : !due ? 'nodate' : due < today ? 'overdue' : due === today ? 'today' : due === tomorrow ? 'tomorrow' : 'next';
      (map[k] = map[k] || []).push(x);
    }
    return order.filter(([k]) => map[k]?.length).map(([k, label]) => ({ key: k, label, items: map[k] }));
  }, [visible, sortBy, isCompletedView, view]);

  const viewInfo = (() => {
    if (view.kind === 'smart') {
      const s = SMART.find(x => x.id === view.id)!;
      return { label: s.label, color: s.color };
    }
    if (view.kind === 'user') {
      return { label: users.find(u => u.id === view.id)?.name || '', color: 'var(--pantone-sudan-brown, #A46F37)' };
    }
    const labels: Record<ListId, string> = {
      work: 'Lavoro', personal: 'Personale', architectural_lines: 'Architectural Lines', email: 'Da email', mine: 'Assegnate a me', byme: 'Assegnate da me',
    };
    return { label: labels[view.id], color: LIST_COLOR[view.id] };
  })();

  const filtersOn = !!(clientId || companyId || assignedToUserId || statusFilter);
  const resetFilters = () => { setClientId(''); setCompanyId(''); setAssignedToUserId(''); setStatusFilter(''); setLocalSearch(''); clearNlpSearch(); };

  const selectView = (v: View) => { setView(v); setNlpResults(null); };
  const isSel = (v: View) => view.kind === v.kind && view.id === v.id;

  /** Admins see under "Persone" every user with open tasks (me first, then by name). */
  const people = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const u of users) if (!(u as any).leave_only) byId.set(u.id, { id: u.id, name: u.name });
    // Anyone who has tasks, even if the users list did not load
    for (const x of todos) {
      if (x.assigned_to_user_id && !byId.has(x.assigned_to_user_id)) {
        byId.set(x.assigned_to_user_id, { id: x.assigned_to_user_id, name: x.assigned_to_user?.name || '' });
      }
    }
    // Only people with at least one open task
    const list = [...byId.values()].filter(u => u.name && todos.some(x => x.assigned_to_user_id === u.id && !isDone(x)));
    return [...list].sort((a, b) => (a.id === user?.id ? -1 : b.id === user?.id ? 1 : (a.name || '').localeCompare(b.name || '')));
  }, [users, todos, user?.id]);

  // ---- Row ----
  const renderRow = (todo: TodoItem) => {
    const status = normalizeStatus(todo.status);
    const done = status === 'completed';
    const due = dueKey(todo);
    const today = todayKey();
    const assigneeName = todo.assigned_to_user?.name || getUserName(todo.assigned_to_user_id) || '';
    const creatorName = (todo as any).created_by_user?.name || getUserName(todo.created_by_user_id);
    const clientName = todo.client?.name || getClientName(todo.client_id);
    const companyName = todo.company?.name || getCompanyName(todo.company_id);
    const lastUpdate = [...(todo.updates || [])].sort((a, b) =>
      (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || ''))[0];
    const prio = todo.priority || 1;
    const sourceLabel = (todo.visit_report_id || todo.visit_id) ? tr('Incontro') : todo.claim_id ? tr('Reclamo') : todo.company_visit_id ? tr('Incontro fornitore') : null;
    const dueClass = done ? '' : due < today ? ' late' : due === today ? ' today' : '';
    const dueLabel = !due ? '' : done ? keyToShort(due) : due < today ? tr('Scaduta {d}', { d: keyToShort(due) })
      : due === today ? tr('Oggi') : due === addDays(1) ? tr('Domani') : keyToShort(due);

    return (
      <div
        key={todo.id}
        id={`task-row-${todo.id}`}
        className={`df-row${done ? ' done' : ''}${highlightId === todo.id ? ' hl' : ''}${emailTodo?.id === todo.id ? ' sel' : ''}`}
      >
        <button
          type="button"
          className={`df-check${done ? ' on' : ''}`}
          title={done ? tr('Segna come da fare') : tr('Segna come completata')}
          aria-label={done ? tr('Segna come da fare') : tr('Segna come completata')}
          onClick={() => handleStatusChange(todo.id, done ? 'todo' : 'completed')}
        >
          {done && <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>}
        </button>
        <div className="df-row-body" onClick={() => navigate(`/todos/${todo.id}`)}>
          <div className="df-row-title">
            {prio >= 2 && !done && <span className="df-prio">{prio >= 3 ? '!!!' : '!!'}</span>}
            {todo.title}
            {todo.category && todo.category !== 'work' && view.kind === 'smart' && (
              <span className="df-cat">{todo.category === 'personal' ? tr('Personale') : 'Architectural Lines'}</span>
            )}
          </div>
          {lastUpdate && (
            <div className="df-row-desc" title={lastUpdate.text}>
              {fmtDay(lastUpdate.date)}{lastUpdate.created_by_user?.name ? ` · ${lastUpdate.created_by_user.name}` : ''}: {lastUpdate.text}
              {(todo.updates?.length || 0) > 1 && <span className="df-muted"> · {tr('{n} sviluppi', { n: todo.updates!.length })}</span>}
            </div>
          )}
          <div className="df-meta">
            {assigneeName && (
              <span className={`df-who${todo.assigned_to_user_id === user?.id ? ' me' : ''}`} title={tr('Assegnata a {name}', { name: assigneeName })}>
                <span className="df-who-ini">{getInitials(assigneeName)}</span>{assigneeName}
              </span>
            )}
            <span className="df-due-wrap" ref={dueEditId === todo.id ? dueRef : undefined} onClick={e => e.stopPropagation()}>
              <button
                type="button"
                className={dueLabel ? `df-due${dueClass}` : 'df-due-add'}
                title={tr('Cambia scadenza')}
                onClick={() => setDueEditId(dueEditId === todo.id ? null : todo.id)}
              >{dueLabel || `+ ${tr('Scadenza')}`}</button>
              {dueEditId === todo.id && (
                <div className="df-due-pop">
                  <button type="button" onClick={() => handleDueChange(todo.id, todayKey())}>{tr('Oggi')}</button>
                  <button type="button" onClick={() => handleDueChange(todo.id, addDays(1))}>{tr('Domani')}</button>
                  <button type="button" onClick={() => handleDueChange(todo.id, addDays(7))}>{tr('Tra una settimana')}</button>
                  <input
                    type="date"
                    defaultValue={due}
                    onChange={e => { if (e.target.value) handleDueChange(todo.id, e.target.value); }}
                  />
                  {due && <button type="button" className="danger" onClick={() => handleDueChange(todo.id, null)}>{tr('Togli scadenza')}</button>}
                </div>
              )}
            </span>
            {(clientName || companyName) && <span className="df-chip">{[clientName, companyName].filter(Boolean).join(' · ')}</span>}
            {todo.source_email_id && (
              <button
                type="button"
                className="df-chip df-mail"
                title={offline ? ONLY_ONLINE : tr("Apri l'email originale")}
                disabled={offline}
                onClick={e => { e.stopPropagation(); setEmailTodo(emailTodo?.id === todo.id ? null : todo); }}
              >
                ✉ {todo.source_email?.subject ? <span className="df-mail-subj">{todo.source_email.subject}</span> : tr('Email')}
              </button>
            )}
            {todo.source_email_id && (
              <button
                type="button"
                className="df-chip df-outlook"
                title={offline ? ONLY_ONLINE : tr('Apri in Outlook')}
                disabled={offline}
                onClick={e => { e.stopPropagation(); openInOutlook(todo.source_email_id!); }}
              >↗ Outlook</button>
            )}
            {sourceLabel && (
              <button
                type="button"
                className="df-chip df-src"
                onClick={e => {
                  e.stopPropagation();
                  const vId = todo.visit_id || (todo as any).visit_report?.visit_id;
                  if ((todo.visit_report_id || todo.visit_id) && vId) navigate(`/visits/${vId}`);
                  else if (todo.claim_id) navigate(`/claims/${todo.claim_id}/edit`);
                  else if (todo.company_visit_id) navigate(`/company-visits/${todo.company_visit_id}/edit`);
                }}
              >{sourceLabel}</button>
            )}
            {(todo.attachments?.length ?? 0) > 0 && <span className="df-muted">📎 {todo.attachments!.length}</span>}
            <span className="df-ins">
              {tr('Inserita {d}', { d: shortDate(todo.created_at) })}
              {creatorName && todo.created_by_user_id !== todo.assigned_to_user_id ? ` ${tr('da {name}', { name: creatorName })}` : ''}
            </span>
            {done && todo.completed_at && (
              <span className="df-closed">
                ✓ {tr('Completata il {d}', { d: shortDate(todo.completed_at) })}
                {todo.completed_by_user?.name ? ` ${tr('da {name}', { name: todo.completed_by_user.name })}` : ''}
              </span>
            )}
          </div>
        </div>
        <div className="df-row-side">
          {prio >= 3 && !done && <span className="df-flag" title={tr('Urgente')}>⚑</span>}
          <div className="df-more" ref={openMoreId === todo.id ? moreRef : undefined}>
            <button type="button" className="df-more-btn" aria-label={tr('Altro')} onClick={() => setOpenMoreId(openMoreId === todo.id ? null : todo.id)}>⋯</button>
            {openMoreId === todo.id && (
              <div className="df-menu">
                <button type="button" onClick={() => navigate(`/todos/${todo.id}`)}>{tr('Visualizza')}</button>
                <button type="button" onClick={() => navigate(`/todos/edit/${todo.id}`)}>{tr('Modifica')}</button>
                <div className="df-menu-sep" />
                {(Object.keys(STATUS_LABEL) as TaskStatus[]).filter(s => s !== status).map(s => (
                  <button type="button" key={s} onClick={() => handleStatusChange(todo.id, s)}>{tr(STATUS_LABEL[s])}</button>
                ))}
                <div className="df-menu-sep" />
                <button type="button" className="danger" onClick={() => handleDelete(todo.id)}>{tr('Elimina')}</button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ---- Render ----
  if (loading) {
    return <div className="df-page lc-page"><div className="df-loading">{tr('Caricamento...')}</div></div>;
  }

  const listItem = (id: ListId, label: string, icon: React.ReactNode) => (
    <button type="button" key={id} className={`df-list${isSel({ kind: 'list', id }) ? ' sel' : ''}`} onClick={() => selectView({ kind: 'list', id })}>
      <span className="df-list-dot" style={{ background: LIST_COLOR[id] }}>{icon}</span>
      <span className="df-list-name">{label}</span>
      <span className="df-list-count">{countOpen({ kind: 'list', id })}</span>
    </button>
  );

  const titleCount = isCompletedView ? completedCount : visible.filter(x => !isDone(x)).length;

  return (
    <div className={`df-page lc-page${emailTodo && !offline ? ' with-mail' : ''}`}>
      {/* Toolbar */}
      <div className="df-toolbar">
        <div className="df-search">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="text" placeholder={tr('Cerca titolo, cliente, fornitore, email...')} value={localSearch} onChange={e => setLocalSearch(e.target.value)} />
        </div>
        <button type="button" className={`pd-btn pd-btn-sm df-filter-btn${showFilters || filtersOn ? ' on' : ''}`} onClick={() => setShowFilters(!showFilters)}>
          {tr('Filtri')}{filtersOn ? ' •' : ''}
        </button>
        <div className="df-toolbar-actions">
          {emailDrafts > 0 && !offline && (
            <button className="pd-btn pd-btn-sm df-btn-mail" onClick={() => navigate('/email-proposte')}
              title={tr('Attività proposte dalle email inoltrate a TradeFlow, da rivedere prima di crearle')}>
              ✉ {tr('Proposte da email ({n})', { n: emailDrafts })}
            </button>
          )}
          <button className="pd-btn pd-btn-sm" disabled={offline} title={tr("Come installare in Outlook il pulsante per creare un'attività da un'email")} onClick={() => window.open('/outlook', '_blank')}>
            {tr('Pulsante Outlook')}
          </button>
          {!isAttivitaApp() && (
            <button className="pd-btn pd-btn-sm" title={tr('Apri Da Fare come app a sé, da aggiungere alla schermata Home')} onClick={() => window.open('/attivita', '_blank')}>
              {tr('App Da Fare')}
            </button>
          )}
          <button className="pd-btn pd-btn-sm lc-btn-pdf" onClick={() => handleExport('pdf')} disabled={exporting || offline}>PDF</button>
          <button className="pd-btn pd-btn-sm lc-btn-xls" onClick={() => handleExport('excel')} disabled={exporting || offline}>Excel</button>
          <button className="pd-btn pd-btn-primary" onClick={() => navigate('/todos/new')}>+ {tr('Nuova')}</button>
        </div>
      </div>

      {showFilters && (
        <div className="df-filters">
          <SearchSelect className="tasks-filter-select" value={clientId} onChange={setClientId} options={clients} emptyLabel={tr('Tutti i clienti')} placeholder={tr('Cerca cliente...')} />
          <SearchSelect className="tasks-filter-select" value={companyId} onChange={setCompanyId} options={companies} emptyLabel={tr('Tutti i fornitori')} placeholder={tr('Cerca fornitore...')} />
          <select className={`tasks-filter-select${statusFilter ? ' active' : ''}`} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">{tr('Tutti gli stati')}</option>
            <option value="todo">{tr('Aperta')}</option>
            <option value="completed">{tr('Chiusa')}</option>
          </select>
          {isAdmin && (
            <select className={`tasks-filter-select${assignedToUserId ? ' active' : ''}`} value={assignedToUserId} onChange={e => setAssignedToUserId(e.target.value)}>
              <option value="">{tr('Tutti gli assegnatari')}</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
          <form className="df-nlp" onSubmit={handleNlpSearch}>
            <input type="text" placeholder={tr('Ricerca in linguaggio naturale... es. "attività scadute per il cliente X"')} value={nlpQuery} onChange={e => setNlpQuery(e.target.value)} disabled={nlpSearching} />
            <button type="submit" className="pd-btn pd-btn-sm" disabled={nlpSearching || !nlpQuery.trim() || offline}>{nlpSearching ? tr('Ricerca in corso...') : tr('Ricerca AI')}</button>
          </form>
          {(filtersOn || nlpResults !== null || localSearch) && (
            <button type="button" className="pd-btn pd-btn-sm" onClick={resetFilters}>✕ {tr('Azzera filtri')}</button>
          )}
        </div>
      )}

      <DaFareOfflineNotice />
      {error && <div className="lc-alert-box lc-alert-error df-alert">{error}</div>}
      {success && <div className="lc-alert-box lc-alert-ok df-alert">{success}</div>}

      <div className="df-layout">
        {/* Left: tiles and lists */}
        <aside className="df-side">
          <div className="df-tiles">
            {SMART.map(s => {
              const v: View = { kind: 'smart', id: s.id };
              const n = s.id === 'completed' ? completedCount : countOpen(v);
              return (
                <button type="button" key={s.id} className={`df-tile${isSel(v) ? ' sel' : ''}`} style={{ background: s.color }} onClick={() => selectView(v)}>
                  <span className="df-tile-top">
                    <span className="df-tile-icon">{s.icon}</span>
                    <span className="df-tile-n">{n}</span>
                  </span>
                  <span className="df-tile-label">{tr(s.label)}</span>
                </button>
              );
            })}
          </div>

          <div className="df-lists">
            <div className="df-lists-h">{tr('I miei elenchi')}</div>
            {listItem('work', tr('Lavoro'), '●')}
            {listItem('personal', tr('Personale'), '●')}
            {isStefano && listItem('architectural_lines', 'Architectural Lines', '●')}
            {listItem('email', tr('Da email'), '✉')}
            <div className="df-lists-h">{tr('Persone')}</div>
            {isAdmin ? people.map(u => {
              const v: View = { kind: 'user', id: u.id };
              return (
                <button type="button" key={u.id} className={`df-list${isSel(v) ? ' sel' : ''}`} onClick={() => selectView(v)}>
                  <span className="df-list-dot" style={{ background: u.id === user?.id ? LIST_COLOR.mine : 'var(--pantone-tigers-eye, #937D64)' }}>{getInitials(u.name || '')}</span>
                  <span className="df-list-name">{u.id === user?.id ? tr('{name} (io)', { name: u.name }) : u.name}</span>
                  <span className="df-list-count">{countOpen(v)}</span>
                </button>
              );
            }) : listItem('mine', tr('Assegnate a me'), getInitials(user?.name || ''))}
            {listItem('byme', tr('Assegnate da me'), '→')}
          </div>
        </aside>

        {/* Center: the list */}
        <section className="df-main">
          <div className="df-title" style={{ color: viewInfo.color }}>
            <h1>{tr(viewInfo.label)}</h1>
            <span className="df-title-n">{titleCount}</span>
          </div>
          <div className="df-sub">
            <span>
              {isCompletedView ? tr('{n} completate', { n: completedCount }) : (
                <>
                  {tr('{n} completate', { n: completedCount })} · <button type="button" className="df-link" onClick={() => setShowCompleted(!showCompleted)}>{showCompleted ? tr('Nascondi') : tr('Mostra')}</button>
                </>
              )}
              {nlpResults !== null && <> · <span className="df-muted">{tr('(risultati ricerca AI)')}</span> <button type="button" className="df-link" onClick={clearNlpSearch}>{tr('Pulisci')}</button></>}
            </span>
            {!isCompletedView && (
              <button type="button" className="df-link df-sort" onClick={() => setSortBy(sortBy === 'due_date' ? 'priority' : 'due_date')}>
                {sortBy === 'due_date' ? tr('Ordina per scadenza') : tr('Ordina per priorità')} ▾
              </button>
            )}
          </div>

          {visible.length === 0 ? (
            <div className="df-empty">
              <div className="df-empty-icon">✓</div>
              <div>{tr('Niente da fare qui')}</div>
              <small>{tr('Prova un altro elenco o crea una nuova attività')}</small>
            </div>
          ) : sections.map(sec => (
            <div key={sec.key} className="df-section">
              {sec.label && <div className={`df-section-h${sec.key === 'overdue' ? ' late' : ''}`}>{tr(sec.label)}</div>}
              {sec.items.map(renderRow)}
            </div>
          ))}
        </section>

        {/* Right: the original email */}
        {emailTodo?.source_email_id && !offline && (
          <aside className="df-mailpanel">
            <EmailSource emailId={emailTodo.source_email_id} todoId={emailTodo.id} attachments={emailTodo.attachments} onClose={() => setEmailTodo(null)} />
          </aside>
        )}
      </div>
    </div>
  );
};

export default Tasks;
