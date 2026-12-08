import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useFocusCard } from '../hooks/useFocusCard';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Company, CompanyVisit, User } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/CompanyVisits.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/ListRows.css';
import '../styles/restyle/CompanyVisitsList.css';
import { fmtNum } from '../utils/numberFormat';
import { useT, tr } from '../i18n';

// ---- Status helpers ----
type VisitStatus = 'scheduled' | 'completed' | 'cancelled';

const STATUS_CONFIG: Record<VisitStatus, { label: string; color: string }> = {
  scheduled:  { label: 'Programmato',  color: '#A46F37' },
  completed:  { label: 'Completato',  color: '#7A7E3A' },
  cancelled:  { label: 'Annullato',  color: '#8B7D6E' },
};

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

// ---- Component ----
export const CompanyVisits: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';

  // Data
  const [visits, setVisits] = useState<CompanyVisit[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  // Filters
  const [companyId, setCompanyId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // UI
  const [loading, setLoading] = useState(true);
  // Back from editing the supplier of a meeting: open the list on that meeting
  const location = useLocation();
  useFocusCard((location.state as any)?.focusId, !loading,
    () => navigate(location.pathname + location.search, { replace: true, state: null }));
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [exporting, setExporting] = useState(false);

  // Clear alerts
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(''), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

  useEffect(() => {
    if (error) {
      const t = setTimeout(() => setError(''), 6000);
      return () => clearTimeout(t);
    }
  }, [error]);

  // ---- Data loading ----
  useEffect(() => { loadData(); }, []);
  useEffect(() => { loadVisits(); }, [companyId, statusFilter]);

  const loadData = async () => {
    try {
      setLoading(true);
      try {
        const r = await apiService.getCompanies();
        if (r.success && r.data) setCompanies(r.data);
      } catch {}
      try {
        const r = await apiService.getUsers();
        if (r.success && r.data) setUsers(r.data);
      } catch {}
      await loadVisits();
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  const loadVisits = async () => {
    try {
      const filters: any = {};
      if (companyId) filters.companyId = companyId;
      if (statusFilter) filters.status = statusFilter;

      const response = await apiService.getCompanyVisits(filters);
      if (response.success) {
        const data = Array.isArray(response.data) ? response.data : [];
        setVisits(data);
      }
    } catch {
      setError(tr('Errore nel caricamento degli incontri con i fornitori'));
    }
  };

  // ---- Actions ----
  const handleDelete = async (visitId: string) => {
    if (!window.confirm(tr('Eliminare questo incontro con il fornitore?'))) return;
    try {
      await apiService.deleteCompanyVisit(visitId);
      setSuccess(tr('Incontro con il fornitore eliminato'));
      loadVisits();
    } catch {
      setError(tr('Errore nell\'eliminazione dell\'incontro con il fornitore'));
    }
  };

  // ---- Computed data ----
  const getCompanyName = useCallback((id: string) => {
    return companies.find(c => c.id === id)?.name || '-';
  }, [companies]);

  const getUserName = useCallback((id: string) => {
    return users.find(u => u.id === id)?.name || id;
  }, [users]);

  const getParticipantsDisplay = useCallback((visit: CompanyVisit) => {
    const parts: string[] = [];

    if (visit.participants_user_ids) {
      try {
        const ids: string[] = JSON.parse(visit.participants_user_ids);
        if (Array.isArray(ids) && ids.length > 0) {
          const names = ids.map(id => getUserName(id));
          parts.push(names.join(', '));
        }
      } catch {
        // invalid JSON, skip
      }
    }

    if (visit.participants_external) {
      parts.push(visit.participants_external);
    }

    return parts.length > 0 ? parts.join('; ') : '-';
  }, [getUserName]);

  // KPIs
  const kpis = useMemo(() => {
    let scheduled = 0, completed = 0, cancelled = 0;
    for (const v of visits) {
      if (v.status === 'scheduled') scheduled++;
      else if (v.status === 'completed') completed++;
      else if (v.status === 'cancelled') cancelled++;
    }
    return { scheduled, completed, cancelled, total: visits.length };
  }, [visits]);

  // ---- Export ----
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters: any = {};
      if (companyId) filters.companyId = companyId;
      if (statusFilter) filters.status = statusFilter;
      const blob = format === 'pdf'
        ? await apiService.exportCompanyVisitsPdf(filters)
        : await apiService.exportCompanyVisitsExcel(filters);
      downloadBlob(blob, `company-visits-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="cv-page lr-page cvl-page"><div className="lr-loading">{tr('Caricamento incontri con i fornitori...')}</div></div>;
  }

  return (
    <div className="cv-page lr-page cvl-page">
      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-soft">{visits.length !== 1 ? tr('{n} incontri', { n: visits.length }) : tr('{n} incontro', { n: visits.length })}</span>
          </div>
          <h1 className="pd-title">{t('page.company-visits')}</h1>
          <p className="pd-subtitle">{tr('Gestisci gli incontri con i fornitori')}</p>
        </div>
        <div className="lr-hero-actions">
          <button className="pd-btn pd-btn-sm lr-btn-pdf" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm lr-btn-xls" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-primary" onClick={() => navigate('/company-visits/new')}>
            {tr('+ Nuovo incontro')}
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="cv-alert cv-alert-error">{error}</div>}
      {success && <div className="cv-alert cv-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-sudan-brown)' } as React.CSSProperties}>
          <span>{tr('Programmati')}</span>
          <strong>{kpis.scheduled}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-palm)' } as React.CSSProperties}>
          <span>{tr('Completati')}</span>
          <strong>{kpis.completed}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-tigers-eye)' } as React.CSSProperties}>
          <span>{tr('Annullati')}</span>
          <strong>{kpis.cancelled}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-tibetan-red)' } as React.CSSProperties}>
          <span>{tr('Totale')}</span>
          <strong>{fmtNum(kpis.total)}</strong>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="lr-filters">
        <div className="lr-filters-row">
          <select
            className={companyId ? 'active' : undefined}
            value={companyId}
            onChange={e => setCompanyId(e.target.value)}
          >
            <option value="">{tr('Tutti i fornitori')}</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <select
            className={statusFilter ? 'active' : undefined}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="">{tr('Tutti gli stati')}</option>
            <option value="scheduled">{tr('Programmato')}</option>
            <option value="completed">{tr('Completato')}</option>
            <option value="cancelled">{tr('Annullato')}</option>
          </select>

          {(companyId || statusFilter) && (
            <button
              type="button"
              className="lr-reset"
              onClick={() => {
                setCompanyId('');
                setStatusFilter('');
              }}
            >
              ✕ {tr('Azzera filtri')}
            </button>
          )}
        </div>
      </div>

      {/* List: one box per supplier meeting */}
      {visits.length === 0 ? (
        <div className="lr-empty">
          <div className="lr-empty-icon">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </div>
          <div className="lr-empty-text">{tr('Nessun incontro con i fornitori trovato')}</div>
          <div className="lr-empty-hint">{tr('Prova a modificare i filtri o crea un nuovo incontro')}</div>
        </div>
      ) : (
        <div className="lr-list">
          {visits.map(visit => {
            const participants = getParticipantsDisplay(visit);
            const statusConf = STATUS_CONFIG[visit.status as VisitStatus];
            return (
              <div key={visit.id} data-card-id={visit.id} className="lr-card" onDoubleClick={() => navigate(`/company-visits/${visit.id}`)}>
                <div className="lr-main">
                  <div className="lr-top">
                    <span className="lr-code">{formatDate(visit.date)}</span>
                    <span className={`pd-status cvl-status-${visit.status}`}>
                      <i />
                      {statusConf ? tr(statusConf.label) : visit.status}
                    </span>
                  </div>
                  <div className="lr-title">{visit.company?.name || getCompanyName(visit.company_id)}</div>
                </div>

                <dl className="lr-facts cvl-facts">
                  <div>
                    <dt>{tr('Oggetto')}</dt>
                    <dd className="lr-clamp">{visit.subject ? (visit.subject.length > 80 ? visit.subject.substring(0, 80) + '...' : visit.subject) : <span className="lr-muted">-</span>}</dd>
                  </div>
                  <div>
                    <dt>{tr('Partecipanti')}</dt>
                    <dd className="lr-clamp">{participants ? (participants.length > 80 ? participants.substring(0, 80) + '...' : participants) : <span className="lr-muted">-</span>}</dd>
                  </div>
                </dl>

                <div className="lr-side" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                  <div className="lr-actions">
                    <button className="lr-btn primary" onClick={() => navigate(`/company-visits/${visit.id}`)}>
                      {tr('Apri')}
                    </button>
                    <button className="lr-btn" onClick={() => navigate(`/company-visits/${visit.id}/edit`)}>
                      {tr('Modifica')}
                    </button>
                    {isAdmin && (
                      <button className="lr-btn danger" onClick={() => handleDelete(visit.id)}>
                        {tr('Elimina')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default CompanyVisits;
