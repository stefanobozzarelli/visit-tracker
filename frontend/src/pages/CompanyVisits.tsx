import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Company, CompanyVisit, User } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/CompanyVisits.css';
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
    return <div className="cv-page"><div className="cv-loading">{tr('Caricamento incontri con i fornitori...')}</div></div>;
  }

  return (
    <div className="cv-page">
      {/* Header */}
      <div className="cv-header">
        <div className="cv-header-left">
          <h1>{t('page.company-visits')}</h1>
          <p className="cv-header-subtitle">{tr('Gestisci gli incontri con i fornitori')}</p>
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
          <button className="cv-btn-new" onClick={() => navigate('/company-visits/new')}>
            {tr('+ Nuovo incontro')}
          </button>
        </div>
      </div>

      {/* Alerts */}
      {error && <div className="cv-alert cv-alert-error">{error}</div>}
      {success && <div className="cv-alert cv-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="cv-kpi-row">
        <div className="cv-kpi kpi-scheduled">
          <div className="cv-kpi-icon orange">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </div>
          <div className="cv-kpi-body">
            <div className="cv-kpi-value">{kpis.scheduled}</div>
            <div className="cv-kpi-label">{tr('Programmati')}</div>
          </div>
        </div>
        <div className="cv-kpi kpi-completed">
          <div className="cv-kpi-icon green">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
          </div>
          <div className="cv-kpi-body">
            <div className="cv-kpi-value">{kpis.completed}</div>
            <div className="cv-kpi-label">{tr('Completati')}</div>
          </div>
        </div>
        <div className="cv-kpi kpi-cancelled">
          <div className="cv-kpi-icon gray">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
          </div>
          <div className="cv-kpi-body">
            <div className="cv-kpi-value">{kpis.cancelled}</div>
            <div className="cv-kpi-label">{tr('Annullati')}</div>
          </div>
        </div>
        <div className="cv-kpi kpi-total">
          <div className="cv-kpi-icon blue">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </div>
          <div className="cv-kpi-body">
            <div className="cv-kpi-value">{fmtNum(kpis.total)}</div>
            <div className="cv-kpi-label">{tr('Totale')}</div>
          </div>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="cv-toolbar">
        <div className="cv-filters-row">
          <select
            className={`cv-filter-select${companyId ? ' active' : ''}`}
            value={companyId}
            onChange={e => setCompanyId(e.target.value)}
          >
            <option value="">{tr('Tutti i fornitori')}</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <select
            className={`cv-filter-select${statusFilter ? ' active' : ''}`}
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
              className="cv-reset-btn"
              onClick={() => {
                setCompanyId('');
                setStatusFilter('');
              }}
            >
              {tr('Azzera filtri')}
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="cv-table-wrap">
        {visits.length > 0 && (
          <div className="cv-result-count">
            {visits.length !== 1 ? tr('{n} incontri', { n: visits.length }) : tr('{n} incontro', { n: visits.length })}
          </div>
        )}

        {visits.length === 0 ? (
          <div className="cv-empty">
            <div className="cv-empty-icon">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            </div>
            <div className="cv-empty-text">{tr('Nessun incontro con i fornitori trovato')}</div>
            <div className="cv-empty-hint">{tr('Prova a modificare i filtri o crea un nuovo incontro')}</div>
          </div>
        ) : (
          <div className="cv-table-scroll">
            <table className="cv-table">
              <thead>
                <tr>
                  <th style={{ width: '15%' }}>{tr('Fornitore')}</th>
                  <th style={{ width: '10%' }}>{tr('Data')}</th>
                  <th style={{ width: '20%' }}>{tr('Oggetto')}</th>
                  <th style={{ width: '25%' }}>{tr('Partecipanti')}</th>
                  <th style={{ width: '10%' }}>{tr('Stato')}</th>
                  <th style={{ width: '1%' }}>{tr('Azioni')}</th>
                </tr>
              </thead>
              <tbody>
                {visits.map(visit => (
                  <tr key={visit.id} onDoubleClick={() => navigate(`/company-visits/${visit.id}`)} style={{ cursor: 'pointer' }}>
                    <td>
                      <div className="cv-company-name">
                        {visit.company?.name || getCompanyName(visit.company_id)}
                      </div>
                    </td>
                    <td>{formatDate(visit.date)}</td>
                    <td style={{ maxWidth: '250px', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                      {visit.subject ? (visit.subject.length > 80 ? visit.subject.substring(0, 80) + '...' : visit.subject) : '-'}
                    </td>
                    <td style={{ maxWidth: '300px', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                      {(() => {
                        const display = getParticipantsDisplay(visit);
                        return display.length > 80 ? display.substring(0, 80) + '...' : display;
                      })()}
                    </td>
                    <td>
                      <span className={`cv-status-pill status-${visit.status}`}>
                        <span className="cv-status-dot" />
                        {STATUS_CONFIG[visit.status as VisitStatus] ? tr(STATUS_CONFIG[visit.status as VisitStatus].label) : visit.status}
                      </span>
                    </td>
                    <td onClick={e => e.stopPropagation()}>
                      <div className="cv-actions">
                        <button
                          className="cv-action-btn primary"
                          onClick={() => navigate(`/company-visits/${visit.id}`)}
                        >
                          {tr('Apri')}
                        </button>
                        <button
                          className="cv-action-btn"
                          onClick={() => navigate(`/company-visits/${visit.id}/edit`)}
                        >
                          {tr('Modifica')}
                        </button>
                        {isAdmin && (
                          <button
                            className="cv-action-btn danger"
                            onClick={() => handleDelete(visit.id)}
                          >
                            {tr('Elimina')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default CompanyVisits;
