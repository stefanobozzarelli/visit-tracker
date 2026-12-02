import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Opportunity, Client, Company } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/Opportunities.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/Opportunities.css';
import { itNumberFormat } from '../utils/numberFormat';
import { useT, tr } from '../i18n';

// ---- Status helpers ----
type OppStatus = 'open' | 'in_progress' | 'qualified' | 'negotiation' | 'closed_won' | 'closed_lost';

const STATUS_CONFIG: Record<OppStatus, { label: string; color: string; tone: string }> = {
  open:        { label: 'Open',        color: '#A46F37', tone: 't-brown' },
  in_progress: { label: 'In Progress', color: '#6F303A', tone: 't-red' },
  qualified:   { label: 'Qualified',   color: '#94CCCF', tone: 't-teal' },
  negotiation: { label: 'Negotiation', color: '#937D64', tone: 't-gray' },
  closed_won:  { label: 'Closed Won',  color: '#B0AF6A', tone: 't-olive' },
  closed_lost: { label: 'Closed Lost', color: '#AF6047', tone: 't-spice' },
};

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

const formatCurrency = (val?: number, currency?: string) => {
  if (val == null) return '-';
  return itNumberFormat({ style: 'currency', currency: currency || 'EUR' }).format(val);
};

// ---- Component ----
export const Opportunities: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';

  // Data
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  // Expand
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Filters
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // UI
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Clear alerts
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(''), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

  // Handle highlight from URL
  useEffect(() => {
    const highlight = searchParams.get('highlight');
    if (highlight) {
      setHighlightId(highlight);
      setTimeout(() => {
        const element = document.getElementById(`opp-${highlight}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
      const timer = setTimeout(() => setHighlightId(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [searchParams]);

  useEffect(() => {
    if (error) {
      const t = setTimeout(() => setError(''), 6000);
      return () => clearTimeout(t);
    }
  }, [error]);

  // ---- Data loading ----
  useEffect(() => { loadData(); }, []);
  useEffect(() => { loadOpportunities(); }, [clientId, companyId, statusFilter]);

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
      await loadOpportunities();
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  const loadOpportunities = async () => {
    try {
      const filters: any = {};
      if (clientId) filters.client_id = clientId;
      if (companyId) filters.company_id = companyId;
      if (statusFilter) filters.status = statusFilter;

      const response = await apiService.getOpportunities(filters);
      if (response.success) {
        const data = Array.isArray(response.data) ? response.data : [];
        setOpportunities(data);
      }
    } catch {
      setError(tr('Errore nel caricamento delle opportunità'));
    }
  };

  // ---- Actions ----
  const handleDelete = async (oppId: string) => {
    if (!window.confirm(tr('Eliminare questa opportunità?'))) return;
    try {
      await apiService.deleteOpportunity(oppId);
      setSuccess(tr('Opportunità eliminata'));
      loadOpportunities();
    } catch (err: any) {
      setError(err?.response?.data?.error || tr('Errore durante l\'eliminazione dell\'opportunità'));
    }
  };

  const handleStatusChange = async (oppId: string, newStatus: string) => {
    try {
      await apiService.updateOpportunity(oppId, { status: newStatus });
      setOpportunities(prev => prev.map(o => o.id === oppId ? { ...o, status: newStatus as OppStatus } : o));
    } catch {
      setError(tr('Errore durante l\'aggiornamento dello stato'));
    }
  };

  const canDelete = (opp: Opportunity) => {
    if (isAdmin) return true;
    return opp.created_by_user_id === user?.id;
  };

  // ---- Computed data ----
  const getClientName = useCallback((id: string) => {
    return clients.find(c => c.id === id)?.name || '-';
  }, [clients]);

  const getCompanyName = useCallback((id: string) => {
    return companies.find(c => c.id === id)?.name || '-';
  }, [companies]);

  // KPIs
  const kpis = useMemo(() => {
    let open = 0, inProgress = 0, qualified = 0, negotiation = 0, closedWon = 0, closedLost = 0;
    for (const o of opportunities) {
      if (o.status === 'open') open++;
      else if (o.status === 'in_progress') inProgress++;
      else if (o.status === 'qualified') qualified++;
      else if (o.status === 'negotiation') negotiation++;
      else if (o.status === 'closed_won') closedWon++;
      else if (o.status === 'closed_lost') closedLost++;
    }
    return { open, inProgress, qualified, negotiation, closedWon, closedLost };
  }, [opportunities]);

  // ---- Export ----
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters: any = {};
      if (clientId) filters.client_id = clientId;
      if (companyId) filters.company_id = companyId;
      if (statusFilter) filters.status = statusFilter;
      const blob = format === 'pdf'
        ? await apiService.exportOpportunitiesPdf(filters)
        : await apiService.exportOpportunitiesExcel(filters);
      downloadBlob(blob, `opportunities-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="opp-page rsl-opps"><div className="rsl-loading">{tr('Caricamento opportunità...')}</div></div>;
  }

  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="opp-page rsl-opps">
      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{opportunities.length !== 1 ? tr('{n} opportunità', { n: opportunities.length }) : tr('1 opportunità')}</span>
          </div>
          <h1 className="pd-title">{t('page.opportunities')}</h1>
          <p className="pd-subtitle">{tr('Segui e gestisci le opportunità di vendita lungo la pipeline')}</p>
        </div>
        <div className="rsl-hero-actions">
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-primary" onClick={() => navigate('/opportunities/new')}>
            {tr('+ Nuova opportunità')}
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="rsl-alert rsl-alert-error">{error}</div>}
      {success && <div className="rsl-alert rsl-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent(STATUS_CONFIG.open.color)}><span>{tr('Aperte')}</span><strong>{kpis.open}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.in_progress.color)}><span>{tr('In corso')}</span><strong>{kpis.inProgress}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.qualified.color)}><span>{tr('Qualificate')}</span><strong>{kpis.qualified}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.negotiation.color)}><span>{tr('In trattativa')}</span><strong>{kpis.negotiation}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.closed_won.color)}><span>{tr('Vinte')}</span><strong>{kpis.closedWon}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.closed_lost.color)}><span>{tr('Perse')}</span><strong>{kpis.closedLost}</strong></div>
      </div>

      {/* Filter toolbar */}
      <div className="rsl-filters">
        <select
          className={clientId ? 'active' : ''}
          value={clientId}
          onChange={e => setClientId(e.target.value)}
        >
          <option value="">{tr('Tutti i clienti')}</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select
          className={companyId ? 'active' : ''}
          value={companyId}
          onChange={e => setCompanyId(e.target.value)}
        >
          <option value="">{tr('Tutti i fornitori')}</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select
          className={statusFilter ? 'active' : ''}
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
        >
          <option value="">{tr('Tutti gli stati')}</option>
          <option value="open">{tr('Aperta')}</option>
          <option value="in_progress">{tr('In corso')}</option>
          <option value="qualified">{tr('Qualificata')}</option>
          <option value="negotiation">{tr('In trattativa')}</option>
          <option value="closed_won">{tr('Chiusa vinta')}</option>
          <option value="closed_lost">{tr('Chiusa persa')}</option>
        </select>
        {(clientId || companyId || statusFilter) && (
          <button
            type="button"
            className="pd-btn pd-btn-sm"
            onClick={() => {
              setClientId('');
              setCompanyId('');
              setStatusFilter('');
            }}
          >
            {tr('Azzera filtri')}
          </button>
        )}
      </div>

      {/* List */}
      {opportunities.length > 0 && (
        <div className="rsl-count">
          {opportunities.length !== 1 ? tr('{n} opportunità', { n: opportunities.length }) : tr('1 opportunità')}
        </div>
      )}

      {opportunities.length === 0 ? (
        <div className="rsl-empty">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>
          <strong>{tr('Nessuna opportunità trovata')}</strong>
          <div>{tr('Prova a cambiare i filtri o crea una nuova opportunità')}</div>
        </div>
      ) : (
        <div className="rsl-cards">
          {opportunities.map(opp => {
            const advanceCount = opp.advances?.length || 0;
            const cfg = STATUS_CONFIG[opp.status as OppStatus];
            const expanded = expandedId === opp.id;

            return (
              <div
                key={opp.id}
                id={`opp-${opp.id}`}
                className={`rsl-card${highlightId === opp.id ? ' highlighted' : ''}`}
                style={{ '--rsl-stripe': cfg?.color || '#C7C4C1' } as React.CSSProperties}
                role="button"
                tabIndex={0}
                aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : opp.id)}
                onDoubleClick={() => navigate(`/opportunities/${opp.id}`)}
                onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) navigate(`/opportunities/${opp.id}`); }}
              >
                <div className="rsl-card-main">
                  <div className="rsl-card-top">
                    <select
                      className={`rsl-status ${cfg?.tone || 't-gray'}`}
                      value={opp.status}
                      onChange={e => { e.stopPropagation(); handleStatusChange(opp.id, e.target.value); }}
                      onClick={e => e.stopPropagation()}
                      onDoubleClick={e => e.stopPropagation()}
                    >
                      <option value="open">{tr('Aperta')}</option>
                      <option value="in_progress">{tr('In corso')}</option>
                      <option value="qualified">{tr('Qualificata')}</option>
                      <option value="negotiation">{tr('In trattativa')}</option>
                      <option value="closed_won">{tr('Chiusa vinta')}</option>
                      <option value="closed_lost">{tr('Chiusa persa')}</option>
                    </select>
                  </div>
                  <div className="rsl-card-title">
                    <span className="rsl-caret" aria-hidden>{expanded ? '▾' : '▸'}</span>
                    {opp.title || (opp as any).name}
                  </div>
                </div>
                <dl className="rsl-card-facts">
                  <div><dt>{tr('Cliente')}</dt><dd>{opp.client?.name || getClientName(opp.client_id)}</dd></div>
                  <div><dt>{tr('Fornitore')}</dt><dd>{opp.company?.name || getCompanyName(opp.company_id)}</dd></div>
                  <div><dt>{tr('Data chiusura')}</dt><dd>{opp.expected_close_date ? formatDate(opp.expected_close_date) : '-'}</dd></div>
                  <div><dt>{tr('Avanzamenti')}</dt><dd>{advanceCount}</dd></div>
                </dl>
                <div className="rsl-card-bottom">
                  <div className="rsl-card-values">
                    <div><span>{tr('Valore')}</span><strong>{formatCurrency(opp.estimated_value, opp.currency)}</strong></div>
                  </div>
                  <div className="rsl-actions" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                    <button className="rsl-btn primary" onClick={() => navigate(`/opportunities/${opp.id}`)}>
                      {tr('Vedi')}
                    </button>
                    <button className="rsl-btn" onClick={() => navigate(`/opportunities/${opp.id}/edit`)}>
                      {tr('Modifica')}
                    </button>
                    {canDelete(opp) && (
                      <button className="rsl-btn delete" onClick={() => handleDelete(opp.id)}>
                        {tr('Elimina')}
                      </button>
                    )}
                  </div>
                </div>
                {expanded && (
                  <div className="rsl-card-extra" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                    {opp.advances && opp.advances.length > 0 ? (
                      <>
                        <div className="rsl-extra-title">{tr('Avanzamenti ({n})', { n: opp.advances.length })}</div>
                        <div className="rsl-extra-list">
                          {[...opp.advances].sort((a, b) => new Date(b.date || b.created_at).getTime() - new Date(a.date || a.created_at).getTime()).map(adv => (
                            <div key={adv.id} className="rsl-extra-row">
                              <span className="rsl-extra-date">{adv.date ? formatDate(adv.date) : formatDate(adv.created_at)}</span>
                              <span className="rsl-extra-who">{adv.created_by_user?.name || '-'}</span>
                              <span className="rsl-extra-text">{adv.description}</span>
                              {adv.attachments && adv.attachments.length > 0 && (
                                <span className="rsl-extra-who">📎 {adv.attachments.length}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <span className="rsl-extra-who">{tr('Nessun avanzamento')}</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Opportunities;
