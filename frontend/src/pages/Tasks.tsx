import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SearchSelect } from '../components/SearchSelect';
import { fmtDay } from '../components/TodoUpdatesPanel';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { TodoistDeletedNotice } from '../components/TodoistDeletedNotice';
import { TodoItem, Client, Company, User } from '../types';
import axios from 'axios';
import { config } from '../config';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/ProjectDetail.css';
import '../styles/restyle/ListChrome.css';
import '../styles/Tasks.css';
import { useT, tr } from '../i18n';
import { isAttivitaApp } from '../utils/appMode';

const API_BASE_URL = config.API_BASE_URL;

// ---- Status helpers ----
type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'completed';

const STATUS_CONFIG: Record<TaskStatus, { label: string; dot: string }> = {
  todo:        { label: 'Da fare',       dot: '#A46F37' },
  in_progress: { label: 'In corso', dot: '#6f303a' },
  waiting:     { label: 'In attesa',     dot: '#937D64' },
  completed:   { label: 'Completata',   dot: '#7A7E3A' },
};

const normalizeStatus = (s: string): TaskStatus => {
  if (s === 'done' || s === 'completed') return 'completed';
  if (s === 'in_progress') return 'in_progress';
  if (s === 'waiting') return 'waiting';
  return 'todo';
};

// Map display status back to API value
const statusToApi = (s: TaskStatus): string => {
  if (s === 'completed') return 'done';
  return s;
};

// ---- Date helpers ----
const isOverdue = (dueDate?: string, status?: string): boolean => {
  if (!dueDate || status === 'completed' || status === 'done') return false;
  return new Date(dueDate) < new Date(new Date().toDateString());
};

const isDueSoon = (dueDate?: string, status?: string): boolean => {
  if (!dueDate || status === 'completed' || status === 'done') return false;
  const d = new Date(dueDate);
  const today = new Date(new Date().toDateString());
  const in3Days = new Date(today);
  in3Days.setDate(in3Days.getDate() + 3);
  return d >= today && d <= in3Days;
};

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.substring(0, 2).toUpperCase();
};

// ---- Component ----
export const Tasks: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';
  const [highlightId, setHighlightId] = useState<string | null>(null);

  // Data
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  // Filters
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [assignedToUserId, setAssignedToUserId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [thisWeek, setThisWeek] = useState(false);
  const [next7Days, setNext7Days] = useState(false);
  // Filtro dai riquadri in alto (Attività aperte / Scadute / In scadenza / Completate)
  const [kpiFilter, setKpiFilter] = useState<'' | 'open' | 'overdue' | 'week' | 'completed'>('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [localSearch, setLocalSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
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
  const [openStatusId, setOpenStatusId] = useState<string | null>(null);
  const [openMoreId, setOpenMoreId] = useState<string | null>(null);

  // Refs for click-outside
  const statusRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  // Close dropdowns on click outside
  // Emails forwarded to TradeFlow whose proposed Attività still wait for a review
  const [emailDrafts, setEmailDrafts] = useState(0);
  useEffect(() => { apiService.getEmailDrafts().then(r => setEmailDrafts(r.length)).catch(() => setEmailDrafts(0)); }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (openStatusId && statusRef.current && !statusRef.current.contains(e.target as Node)) {
        setOpenStatusId(null);
      }
      if (openMoreId && moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setOpenMoreId(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [openStatusId, openMoreId]);

  // Clear alerts
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(''), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

  // Highlight task from URL param
  useEffect(() => {
    const hId = searchParams.get('highlight');
    if (hId) {
      setHighlightId(hId);
      // Clear filters to make sure the task is visible
      setClientId('');
      setCompanyId('');
      setAssignedToUserId('');
      setStatusFilter('');
      // Auto-clear highlight after 5 seconds
      const t = setTimeout(() => setHighlightId(null), 5000);
      return () => clearTimeout(t);
    }
  }, [searchParams]);

  // Scroll to highlighted task after data loads
  useEffect(() => {
    if (highlightId && todos.length > 0) {
      setTimeout(() => {
        const el = document.getElementById(`task-row-${highlightId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 300);
    }
  }, [highlightId, todos]);

  // ---- Data loading ----
  useEffect(() => { loadData(); }, []);
  useEffect(() => { loadTodos(); }, [clientId, companyId, assignedToUserId, overdue, thisWeek, next7Days, priorityFilter, categoryFilter, sortBy]);

  const loadData = async () => {
    try {
      setLoading(true);
      try {
        const r = await apiService.getClients();
        if (r.success && r.data) setClients(r.data);
      } catch {}
      try {
        const r = await apiService.getCompanies();
        if (r.success && r.data) setCompanies(r.data);
      } catch {}
      try {
        const r = await apiService.getUsers();
        if (r.success && r.data) setUsers(r.data);
      } catch {}
      await loadTodos();
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  const sortTodos = (items: TodoItem[], sort: 'due_date' | 'priority' = sortBy): TodoItem[] => {
    return [...items].sort((a, b) => {
      const so = (s: string) => (s === 'completed' || s === 'done') ? 1 : 0;
      const d = so(a.status) - so(b.status);
      if (d !== 0) return d;
      if (sort === 'priority') {
        const pa = a.priority || 1;
        const pb = b.priority || 1;
        if (pa !== pb) return pb - pa; // high priority first
      }
      const da = a.due_date ? new Date(a.due_date).getTime() : Infinity;
      const db = b.due_date ? new Date(b.due_date).getTime() : Infinity;
      return da - db;
    });
  };

  const loadTodos = async () => {
    try {
      const filters: any = {};
      if (clientId) filters.clientId = clientId;
      if (companyId) filters.companyId = companyId;
      if (assignedToUserId) filters.assignedToUserId = assignedToUserId;
      if (overdue) filters.overdue = true;
      if (thisWeek) filters.thisWeek = true;
      if (next7Days) filters.next7Days = true;
      if (priorityFilter) filters.priority = Number(priorityFilter);
      if (categoryFilter) filters.category = categoryFilter;
      if (sortBy) filters.sortBy = sortBy;

      const response = isAdmin
        ? await apiService.getTodos(filters)
        : await apiService.getMyTodos(filters);

      if (response.success) {
        const data = Array.isArray(response.data) ? response.data : [];
        const normalized = data.map((t: any) => ({
          ...t,
          status: normalizeStatus(t.status),
        }));
        setTodos(sortTodos(normalized, sortBy));
        setNlpResults(null);
      }
    } catch {
      setError(tr('Errore nel caricamento delle attività'));
    }
  };

  // ---- Actions ----
  const handleStatusChange = async (todoId: string, newStatus: TaskStatus) => {
    setOpenStatusId(null);
    try {
      setTodos(prev => prev.map(t => t.id === todoId ? { ...t, status: newStatus as any } : t));
      await apiService.updateTodo(todoId, { status: statusToApi(newStatus) });
      setSuccess(tr('Stato aggiornato'));
    } catch {
      setError(tr("Errore nell'aggiornamento dello stato"));
      loadTodos();
    }
  };

  const handleDelete = async (todoId: string) => {
    setOpenMoreId(null);
    if (!window.confirm(tr('Eliminare questa attività?'))) return;
    try {
      await apiService.deleteTodo(todoId);
      setSuccess(tr('Attività eliminata'));
      loadTodos();
    } catch {
      setError(tr("Errore nell'eliminazione dell'attività"));
    }
  };

  // NLP search
  const handleNlpSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlpQuery.trim()) return;
    try {
      setNlpSearching(true);
      const token = localStorage.getItem('token');
      const res = await axios.post(
        `${API_BASE_URL}/search/todos`,
        { query: nlpQuery },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.data.success) {
        const normalized = (res.data.data || []).map((t: any) => ({
          ...t,
          status: normalizeStatus(t.status),
        }));
        setNlpResults(normalized);
      }
    } catch {
      setError(tr('Ricerca non riuscita'));
    } finally {
      setNlpSearching(false);
    }
  };

  const clearNlpSearch = () => {
    setNlpQuery('');
    setNlpResults(null);
  };

  // ---- Computed data ----
  const getClientName = useCallback((id: string) => clients.find(c => c.id === id)?.name || '-', [clients]);
  const getCompanyName = useCallback((id: string) => companies.find(c => c.id === id)?.name || '-', [companies]);
  const getUserName = useCallback((id: string) => users.find(u => u.id === id)?.name || '-', [users]);

  // KPIs computed from full todo list (before filtering)
  const kpis = useMemo(() => {
    const now = new Date(new Date().toDateString());
    const endOfWeek = new Date(now);
    endOfWeek.setDate(endOfWeek.getDate() + (7 - endOfWeek.getDay()));

    let open = 0, overdueCount = 0, dueThisWeek = 0, completed = 0;
    for (const t of todos) {
      const s = normalizeStatus(t.status);
      if (s === 'completed') { completed++; continue; }
      open++;
      if (t.due_date) {
        const d = new Date(t.due_date);
        if (d < now) overdueCount++;
        else if (d <= endOfWeek) dueThisWeek++;
      }
    }
    return { open, overdue: overdueCount, dueThisWeek, completed };
  }, [todos]);

  // Visible rows: apply status filter, search, show completed, NLP results
  const visibleTodos = useMemo(() => {
    let list = nlpResults !== null ? nlpResults : todos;

    // Status filter
    if (statusFilter) {
      list = list.filter(t => normalizeStatus(t.status) === statusFilter);
    }

    // Priority filter (client-side, in case API doesn't support it)
    if (priorityFilter) {
      const pv = Number(priorityFilter);
      list = list.filter(t => (t.priority || 1) === pv);
    }

    // Filtro dai riquadri: stesse regole usate per contarli
    if (kpiFilter) {
      const now = new Date(new Date().toDateString());
      const endOfWeek = new Date(now);
      endOfWeek.setDate(endOfWeek.getDate() + (7 - endOfWeek.getDay()));
      list = list.filter(t => {
        const done = normalizeStatus(t.status) === 'completed';
        if (kpiFilter === 'completed') return done;
        if (done) return false;
        if (kpiFilter === 'open') return true;
        if (!t.due_date) return false;
        const d = new Date(t.due_date);
        if (kpiFilter === 'overdue') return d < now;
        return d >= now && d <= endOfWeek;
      });
    }

    // Show completed toggle (ignorato se il filtro stato o il riquadro chiedono proprio i completati)
    if (!showCompleted && statusFilter !== 'completed' && kpiFilter !== 'completed') {
      list = list.filter(t => normalizeStatus(t.status) !== 'completed');
    }

    // Local text search
    if (localSearch.trim()) {
      const q = localSearch.toLowerCase();
      list = list.filter(t => {
        const title = t.title?.toLowerCase() || '';
        const client = getClientName(t.client_id).toLowerCase();
        const company = getCompanyName(t.company_id).toLowerCase();
        const assignee = getUserName(t.assigned_to_user_id).toLowerCase();
        const clientRel = (t.client?.name || '').toLowerCase();
        const companyRel = (t.company?.name || '').toLowerCase();
        const desc = (t.description || '').toLowerCase();
        const sviluppi = (t.updates || []).map(u => u.text).join(' ').toLowerCase();
        return title.includes(q) || client.includes(q) || company.includes(q) || clientRel.includes(q) || companyRel.includes(q)
          || assignee.includes(q) || desc.includes(q) || sviluppi.includes(q);
      });
    }

    return list;
  }, [todos, nlpResults, statusFilter, priorityFilter, showCompleted, kpiFilter, localSearch, getClientName, getCompanyName, getUserName]);

  // ---- Export ----
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters: any = {};
      if (clientId) filters.clientId = clientId;
      if (companyId) filters.companyId = companyId;
      if (assignedToUserId) filters.assignedToUserId = assignedToUserId;
      if (statusFilter) filters.status = statusToApi(statusFilter as TaskStatus);
      if (overdue) filters.overdue = true;
      if (thisWeek) filters.thisWeek = true;
      if (next7Days) filters.next7Days = true;
      const blob = format === 'pdf'
        ? await apiService.exportTasksPdf(filters)
        : await apiService.exportTasksExcel(filters);
      downloadBlob(blob, `tasks-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="tasks-page lc-page"><div className="tasks-loading">{tr('Caricamento attività...')}</div></div>;
  }

  return (
    <div className="tasks-page lc-page">
      {/* Header */}
      <div className="tasks-header pd-hero lc-hero">
        <div className="tasks-header-left pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{t('page.tasks')}</span>
            <span className="pd-chip">{tr('{n} aperte', { n: kpis.open })}</span>
            {kpis.overdue > 0 && <span className="pd-status stop"><i />{tr('{n} scadute', { n: kpis.overdue })}</span>}
          </div>
          <h1 className="pd-title">{isAdmin ? t('page.tasks') : t('page.my-tasks')}</h1>
          <p className="tasks-header-subtitle pd-subtitle">{tr('Gestisci follow-up, promemoria e azioni del team')}</p>
        </div>
        <div className="lc-hero-actions">
          {!isAttivitaApp() && (
            <button
              className="pd-btn pd-btn-sm"
              title={tr('Apri Attività come app a sé, da aggiungere alla schermata Home')}
              onClick={() => window.open('/attivita', '_blank')}
            >
              {tr('App Attività')}
            </button>
          )}
          {emailDrafts > 0 && (
            <button className="pd-btn pd-btn-sm tk-email-drafts" onClick={() => navigate('/email-proposte')}
              title={tr('Attività proposte dalle email inoltrate a TradeFlow, da rivedere prima di crearle')}>
              ✉ {tr('Proposte da email ({n})', { n: emailDrafts })}
            </button>
          )}
          <button
            className="pd-btn pd-btn-sm"
            title={tr("Come installare in Outlook il pulsante per creare un'attività da un'email")}
            onClick={() => window.open('/outlook', '_blank')}
          >
            {tr('Pulsante Outlook')}
          </button>
          <button className="pd-btn pd-btn-sm lc-btn-pdf" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm lc-btn-xls" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-primary" onClick={() => navigate('/todos/new')}>
            + {tr('Nuova attività')}
          </button>
        </div>
      </div>

      {/* Alerts */}
      {error && <div className="lc-alert-box lc-alert-error">{error}</div>}
      {success && <div className="lc-alert-box lc-alert-ok">{success}</div>}

      {/* KPI row */}
      <div className="pd-kpis">
        <button
          type="button"
          className={`pd-kpi lc-kpi lc-kpi-click${kpiFilter === 'open' ? ' active' : ''}`}
          aria-pressed={kpiFilter === 'open'}
          title={kpiFilter === 'open' ? tr('Clicca di nuovo per togliere il filtro') : tr('Clicca per filtrare la lista')}
          onClick={() => setKpiFilter(kpiFilter === 'open' ? '' : 'open')}
          style={{ ['--pd-accent' as any]: 'var(--pantone-tibetan-red)' }}>
          <span className="lc-kpi-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg></span>
          <div className="lc-kpi-body">
            <strong>{kpis.open}</strong>
            <span>{tr('Attività aperte')}</span>
          </div>
        </button>
        <button
          type="button"
          className={`pd-kpi lc-kpi lc-kpi-click${kpiFilter === 'overdue' ? ' active' : ''}`}
          aria-pressed={kpiFilter === 'overdue'}
          title={kpiFilter === 'overdue' ? tr('Clicca di nuovo per togliere il filtro') : tr('Clicca per filtrare la lista')}
          onClick={() => setKpiFilter(kpiFilter === 'overdue' ? '' : 'overdue')}
          style={{ ['--pd-accent' as any]: 'var(--pantone-spice-route)' }}>
          <span className="lc-kpi-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg></span>
          <div className="lc-kpi-body">
            <strong className={kpis.overdue > 0 ? 'lc-alert' : undefined}>{kpis.overdue}</strong>
            <span>{tr('Scadute')}</span>
          </div>
        </button>
        <button
          type="button"
          className={`pd-kpi lc-kpi lc-kpi-click${kpiFilter === 'week' ? ' active' : ''}`}
          aria-pressed={kpiFilter === 'week'}
          title={kpiFilter === 'week' ? tr('Clicca di nuovo per togliere il filtro') : tr('Clicca per filtrare la lista')}
          onClick={() => setKpiFilter(kpiFilter === 'week' ? '' : 'week')}
          style={{ ['--pd-accent' as any]: 'var(--pantone-sudan-brown)' }}>
          <span className="lc-kpi-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span>
          <div className="lc-kpi-body">
            <strong>{kpis.dueThisWeek}</strong>
            <span>{tr('In scadenza questa settimana')}</span>
          </div>
        </button>
        <button
          type="button"
          className={`pd-kpi lc-kpi lc-kpi-click${kpiFilter === 'completed' ? ' active' : ''}`}
          aria-pressed={kpiFilter === 'completed'}
          title={kpiFilter === 'completed' ? tr('Clicca di nuovo per togliere il filtro') : tr('Clicca per filtrare la lista')}
          onClick={() => setKpiFilter(kpiFilter === 'completed' ? '' : 'completed')}
          style={{ ['--pd-accent' as any]: 'var(--pantone-palm)' }}>
          <span className="lc-kpi-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg></span>
          <div className="lc-kpi-body">
            <strong>{kpis.completed}</strong>
            <span>{tr('Completate')}</span>
          </div>
        </button>
      </div>

      {/* Filter toolbar */}
      <div className="tasks-toolbar">
        <div className="tasks-filters-row">
          <input
            type="text"
            className="tasks-search-input"
            placeholder={tr('Cerca attività, cliente, fornitore...')}
            value={localSearch}
            onChange={e => setLocalSearch(e.target.value)}
          />

          <SearchSelect
            className="tasks-filter-select"
            value={clientId}
            onChange={setClientId}
            options={clients}
            emptyLabel={tr('Tutti i clienti')}
            placeholder={tr('Cerca cliente...')}
          />

          <SearchSelect
            className="tasks-filter-select"
            value={companyId}
            onChange={setCompanyId}
            options={companies}
            emptyLabel={tr('Tutti i fornitori')}
            placeholder={tr('Cerca fornitore...')}
          />

          <select
            className={`tasks-filter-select${statusFilter ? ' active' : ''}`}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="">{tr('Tutti gli stati')}</option>
            <option value="todo">{tr('Da fare')}</option>
            <option value="in_progress">{tr('In corso')}</option>
            <option value="waiting">{tr('In attesa')}</option>
            <option value="completed">{tr('Completata')}</option>
          </select>

          <select
            className={`tasks-filter-select${priorityFilter ? ' active' : ''}`}
            value={priorityFilter}
            onChange={e => setPriorityFilter(e.target.value)}
          >
            <option value="">{tr('Tutte le priorità')}</option>
            <option value="3">&#9733;&#9733;&#9733; {tr('Alta')}</option>
            <option value="2">&#9733;&#9733; {tr('Media')}</option>
            <option value="1">&#9733; {tr('Bassa')}</option>
          </select>

          <select
            className={`tasks-filter-select${categoryFilter ? ' active' : ''}`}
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
          >
            <option value="">{tr('Tutte le categorie')}</option>
            <option value="work">{tr('Lavoro')}</option>
            <option value="personal">{tr('Personale')}</option>
            {(user?.name?.includes('Stefano') || user?.name?.includes('Bozzarelli')) && (
              <option value="architectural_lines">{tr('Linee architettoniche')}</option>
            )}
          </select>

          {isAdmin && (
            <select
              className={`tasks-filter-select${assignedToUserId ? ' active' : ''}`}
              value={assignedToUserId}
              onChange={e => setAssignedToUserId(e.target.value)}
            >
              <option value="">{tr('Tutti gli assegnatari')}</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}

          <div className="tasks-filter-divider" />

          {/* Show warning if filters are active */}
          {(clientId || companyId || assignedToUserId || statusFilter || priorityFilter || categoryFilter || overdue || thisWeek || next7Days || kpiFilter) && (
            <button
              type="button"
              className="tasks-chip tasks-chip-reset"
              onClick={() => {
                setClientId('');
                setCompanyId('');
                setAssignedToUserId('');
                setStatusFilter('');
                setPriorityFilter('');
                setCategoryFilter('');
                setSortBy('due_date');
                setOverdue(false);
                setThisWeek(false);
                setNext7Days(false);
                setKpiFilter('');
                setLocalSearch('');
              }}
            >
              ✕ {tr('Azzera filtri')}
            </button>
          )}

          <button
            type="button"
            className={`tasks-sort-btn${sortBy === 'priority' ? ' active' : ''}`}
            onClick={() => setSortBy(sortBy === 'due_date' ? 'priority' : 'due_date')}
            title={sortBy === 'due_date' ? tr('Ordina per priorità') : tr('Ordina per scadenza')}
          >
            {sortBy === 'due_date' ? tr('Ordina per scadenza') : tr('Ordina per priorità')}
          </button>

          {/* Quick filter chips */}
          <div className="tasks-chips">
            <button
              className={`tasks-chip${overdue ? ' active chip-red' : ''}`}
              onClick={() => setOverdue(!overdue)}
            >
              <span className="tasks-chip-dot" />
              {tr('Scadute')}
            </button>
            <button
              className={`tasks-chip${thisWeek ? ' active chip-orange' : ''}`}
              onClick={() => setThisWeek(!thisWeek)}
            >
              <span className="tasks-chip-dot" />
              {tr('Questa settimana')}
            </button>
            <button
              className={`tasks-chip${next7Days ? ' active' : ''}`}
              onClick={() => setNext7Days(!next7Days)}
            >
              <span className="tasks-chip-dot" />
              {tr('Prossimi 7 giorni')}
            </button>
            <button
              className={`tasks-chip${showCompleted ? ' active' : ''}`}
              onClick={() => setShowCompleted(!showCompleted)}
            >
              <span className="tasks-chip-dot" />
              {tr('Completate')}
            </button>
          </div>
        </div>

        {/* NLP search — subtle, secondary row */}
        <form className="tasks-nlp-row" onSubmit={handleNlpSearch}>
          <input
            type="text"
            className="tasks-nlp-input"
            placeholder={tr('Ricerca in linguaggio naturale... es. "attività scadute per il cliente X"')}
            value={nlpQuery}
            onChange={e => setNlpQuery(e.target.value)}
            disabled={nlpSearching}
          />
          <button type="submit" className="tasks-nlp-btn" disabled={nlpSearching || !nlpQuery.trim()}>
            {nlpSearching ? tr('Ricerca in corso...') : tr('Ricerca AI')}
          </button>
          {nlpResults !== null && (
            <button type="button" className="tasks-nlp-clear" onClick={clearNlpSearch}>
              {tr('Pulisci')}
            </button>
          )}
        </form>
      </div>

      {/* Table */}
      <div className="tasks-table-wrap">
        {visibleTodos.length > 0 && (
          <div className="tasks-result-count">
            {visibleTodos.length !== 1 ? tr('{n} attività', { n: visibleTodos.length }) : tr('1 attività')}
            {nlpResults !== null && ` ${tr('(risultati ricerca AI)')}`}
          </div>
        )}

        {visibleTodos.length === 0 ? (
          <div className="tasks-empty">
            <div className="tasks-empty-icon"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg></div>
            <div className="tasks-empty-text">{tr('Nessuna attività trovata')}</div>
            <div className="tasks-empty-hint">{tr('Prova a modificare i filtri o crea una nuova attività')}</div>
          </div>
        ) : (
          <div className="tasks-table-scroll">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>{tr('Attività')}</th>
                  <th>{tr('Priorità')}</th>
                  <th>{tr('Cliente / Fornitore')}</th>
                  <th>{tr('Assegnata a')}</th>
                  <th>{tr('Stato')}</th>
                  <th>{tr('Scadenza')}</th>
                  <th style={{ width: '1%' }}>{tr('Azioni')}</th>
                </tr>
              </thead>
              <tbody>
                {visibleTodos.map(todo => {
                  const status = normalizeStatus(todo.status);
                  const overdueRow = isOverdue(todo.due_date, todo.status);
                  const soonRow = isDueSoon(todo.due_date, todo.status);
                  const assigneeName = getUserName(todo.assigned_to_user_id);
                  const createdByName = (todo as any).created_by_user?.name;
                  const lastUpdate = [...(todo.updates || [])].sort((a, b) =>
                    (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || ''))[0];

                  const sourceLabel = ((todo as any).visit_report_id || (todo as any).visit_id) ? tr('Incontro') : (todo as any).claim_id ? tr('Reclamo') : (todo as any).company_visit_id ? tr('Incontro fornitore') : null;

                  return (
                    <tr
                      key={todo.id}
                      id={`task-row-${todo.id}`}
                      className={`${overdueRow ? 'row-overdue' : ''}${status === 'completed' ? ' row-completed' : ''}${highlightId === todo.id ? ' row-highlighted' : ''}`}
                      onDoubleClick={() => navigate(`/todos/${todo.id}`)}
                      style={{ cursor: 'pointer' }}
                    >
                      {/* Task title */}
                      <td className="task-title-cell">
                        <div className="task-title">
                          {todo.title}
                          {todo.category && todo.category !== 'work' && (
                            <span
                              className="task-category-badge"
                              style={{
                                display: 'inline-block',
                                padding: '1px 7px',
                                borderRadius: '9999px',
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                marginLeft: '6px',
                                verticalAlign: 'middle',
                                background: todo.category === 'personal' ? 'rgba(111, 48, 58, 0.1)' : 'rgba(164, 111, 55, 0.16)',
                                color: todo.category === 'personal' ? '#6F303A' : '#8A5A2B',
                              }}
                            >
                              {todo.category === 'personal' ? tr('Personale') : tr('Linee arch.')}
                            </span>
                          )}
                          {(todo.attachments?.length ?? 0) > 0 && (
                            <span className="task-attachment-badge" title={todo.attachments!.length === 1 ? tr('1 allegato') : tr('{n} allegati', { n: todo.attachments!.length })}>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: 'middle' }}>
                                <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
                              </svg>
                              {todo.attachments!.length}
                            </span>
                          )}
                        </div>
                        {createdByName && (
                          <div className="task-created-by">{tr('creata da {name}', { name: createdByName })}</div>
                        )}
                        {lastUpdate && (
                          <div className="task-last-update" title={lastUpdate.text}>
                            <span className="task-last-update-date">{fmtDay(lastUpdate.date)}</span>
                            {lastUpdate.created_by_user?.name && <span className="task-last-update-author">{lastUpdate.created_by_user.name}:</span>}
                            {' '}{lastUpdate.text}
                            {(todo.updates?.length || 0) > 1 && <span className="task-last-update-count"> · {tr('{n} sviluppi', { n: todo.updates!.length })}</span>}
                          </div>
                        )}
                        {todo.todoist_deleted_at && (
                          <TodoistDeletedNotice
                            compact
                            todoId={todo.id}
                            deletedAt={todo.todoist_deleted_at}
                            onResolved={() => loadTodos()}
                          />
                        )}
                        {sourceLabel && (
                          <span
                            className="task-source-label task-source-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              if ((todo as any).visit_report_id || (todo as any).visit_id) {
                                const vId = (todo as any).visit_id || (todo as any).visit_report?.visit_id || '';
                                if (vId) {
                                  navigate(`/visits/${vId}`);
                                }
                              } else if ((todo as any).claim_id) {
                                navigate(`/claims/${(todo as any).claim_id}/edit`);
                              } else if ((todo as any).company_visit_id) {
                                navigate(`/company-visits/${(todo as any).company_visit_id}/edit`);
                              }
                            }}
                          >
                            {sourceLabel}
                          </span>
                        )}
                      </td>

                      {/* Priority */}
                      <td>
                        <span className="task-priority-stars">
                          {[1, 2, 3].map(n => (
                            <span key={n} className={n <= (todo.priority || 1) ? 'star filled' : 'star empty'}>
                              {n <= (todo.priority || 1) ? '\u2605' : '\u2606'}
                            </span>
                          ))}
                        </span>
                      </td>

                      {/* Client / Company */}
                      <td className="task-context">
                        <div className="task-client-name">{getClientName(todo.client_id)}</div>
                        <div className="task-company-name">{getCompanyName(todo.company_id)}</div>
                      </td>

                      {/* Assigned To */}
                      <td>
                        <div className="task-assignee">
                          <span className="task-avatar">{getInitials(assigneeName)}</span>
                          <span className="task-assignee-name">{assigneeName}</span>
                        </div>
                      </td>

                      {/* Status */}
                      <td>
                        <div
                          className="task-status-wrap"
                          ref={openStatusId === todo.id ? statusRef : undefined}
                        >
                          <button
                            className={`task-status-pill status-${status}`}
                            onClick={() => setOpenStatusId(openStatusId === todo.id ? null : todo.id)}
                          >
                            <span className="status-dot" />
                            {tr(STATUS_CONFIG[status].label)}
                          </button>
                          {openStatusId === todo.id && (
                            <div className="task-status-dropdown">
                              {(Object.keys(STATUS_CONFIG) as TaskStatus[]).map(s => (
                                <button
                                  key={s}
                                  className={`task-status-option${s === status ? ' selected' : ''}`}
                                  onClick={() => handleStatusChange(todo.id, s)}
                                >
                                  <span className="status-dot" style={{ color: STATUS_CONFIG[s].dot }} />
                                  {tr(STATUS_CONFIG[s].label)}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Due date */}
                      <td>
                        {todo.due_date ? (
                          <span className={`task-due${overdueRow ? ' overdue' : soonRow ? ' soon' : ''}`}>
                            {formatDate(todo.due_date)}
                          </span>
                        ) : (
                          <span className="task-due">-</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td onClick={e => e.stopPropagation()}>
                        <div className="task-actions">
                          <button
                            className="task-action-btn primary"
                            onClick={() => navigate(`/todos/${todo.id}`)}
                          >
                            {tr('Visualizza')}
                          </button>
                          <button
                            className="task-action-btn"
                            onClick={() => navigate(`/todos/edit/${todo.id}`)}
                          >
                            {tr('Modifica')}
                          </button>
                          <button
                            className="task-action-btn danger"
                            onClick={() => handleDelete(todo.id)}
                          >
                            {tr('Elimina')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default Tasks;
