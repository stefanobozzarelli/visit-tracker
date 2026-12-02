import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { TodoistDeletedNotice } from '../components/TodoistDeletedNotice';
import { TodoItem, Client, Company, User } from '../types';
import axios from 'axios';
import { config } from '../config';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/Tasks.css';
import { useT, tr } from '../i18n';

const API_BASE_URL = config.API_BASE_URL;

// ---- Status helpers ----
type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'completed';

const STATUS_CONFIG: Record<TaskStatus, { label: string; dot: string }> = {
  todo:        { label: 'Da fare',       dot: '#ff9500' },
  in_progress: { label: 'In corso', dot: '#6f303a' },
  waiting:     { label: 'In attesa',     dot: '#8e8e93' },
  completed:   { label: 'Completata',   dot: '#34c759' },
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

    // Show completed toggle (ignorato se il filtro stato chiede proprio i completati)
    if (!showCompleted && statusFilter !== 'completed') {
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
        return title.includes(q) || client.includes(q) || company.includes(q) || assignee.includes(q);
      });
    }

    return list;
  }, [todos, nlpResults, statusFilter, priorityFilter, showCompleted, localSearch, getClientName, getCompanyName, getUserName]);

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
    return <div className="tasks-page"><div className="tasks-loading">{tr('Caricamento attività...')}</div></div>;
  }

  return (
    <div className="tasks-page">
      {/* Header */}
      <div className="tasks-header">
        <div className="tasks-header-left">
          <h1>{isAdmin ? t('page.tasks') : t('page.my-tasks')}</h1>
          <p className="tasks-header-subtitle">{tr('Gestisci follow-up, promemoria e azioni del team')}</p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button
            onClick={() => handleExport('pdf')}
            disabled={exporting}
            style={{ padding: '0.5rem 0.75rem', background: '#AF6047', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer' }}
          >
            PDF
          </button>
          <button
            onClick={() => handleExport('excel')}
            disabled={exporting}
            style={{ padding: '0.5rem 0.75rem', background: '#7A7E3A', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer' }}
          >
            Excel
          </button>
          <button className="tasks-btn-new" onClick={() => navigate('/todos/new')}>
            + {tr('Nuova attività')}
          </button>
        </div>
      </div>

      {/* Alerts */}
      {error && <div className="tasks-alert tasks-alert-error">{error}</div>}
      {success && <div className="tasks-alert tasks-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="tasks-kpi-row">
        <div className="tasks-kpi">
          <div className="tasks-kpi-icon blue">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>
          </div>
          <div className="tasks-kpi-body">
            <div className="tasks-kpi-value">{kpis.open}</div>
            <div className="tasks-kpi-label">{tr('Attività aperte')}</div>
          </div>
        </div>
        <div className="tasks-kpi">
          <div className="tasks-kpi-icon red">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
          <div className="tasks-kpi-body">
            <div className={`tasks-kpi-value${kpis.overdue > 0 ? ' alert' : ''}`}>{kpis.overdue}</div>
            <div className="tasks-kpi-label">{tr('Scadute')}</div>
          </div>
        </div>
        <div className="tasks-kpi">
          <div className="tasks-kpi-icon orange">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </div>
          <div className="tasks-kpi-body">
            <div className="tasks-kpi-value">{kpis.dueThisWeek}</div>
            <div className="tasks-kpi-label">{tr('In scadenza questa settimana')}</div>
          </div>
        </div>
        <div className="tasks-kpi">
          <div className="tasks-kpi-icon green">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
          </div>
          <div className="tasks-kpi-body">
            <div className="tasks-kpi-value">{kpis.completed}</div>
            <div className="tasks-kpi-label">{tr('Completate')}</div>
          </div>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="tasks-toolbar">
        <div className="tasks-filters-row">
          <input
            type="text"
            className="tasks-search-input"
            placeholder={tr('Cerca attività...')}
            value={localSearch}
            onChange={e => setLocalSearch(e.target.value)}
          />

          <select
            className={`tasks-filter-select${clientId ? ' active' : ''}`}
            value={clientId}
            onChange={e => setClientId(e.target.value)}
          >
            <option value="">{tr('Tutti i clienti')}</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <select
            className={`tasks-filter-select${companyId ? ' active' : ''}`}
            value={companyId}
            onChange={e => setCompanyId(e.target.value)}
          >
            <option value="">{tr('Tutti i fornitori')}</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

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
          {(clientId || companyId || assignedToUserId || statusFilter || priorityFilter || categoryFilter || overdue || thisWeek || next7Days) && (
            <button
              type="button"
              className="tasks-chip"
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
                setLocalSearch('');
              }}
              style={{ background: '#fff3cd', color: '#856404', borderColor: '#ffc107' }}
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
                                background: todo.category === 'personal' ? '#f5eaec' : '#fef3c7',
                                color: todo.category === 'personal' ? '#6f303a' : '#92400e',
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
