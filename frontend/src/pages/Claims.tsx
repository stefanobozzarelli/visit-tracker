import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Claim, Client, Company } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/Claims.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/Claims.css';
import { useT, tr } from '../i18n';

// ---- Status helpers ----
type ClaimStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

const STATUS_CONFIG: Record<ClaimStatus, { label: string; color: string; tone: string }> = {
  open:        { label: 'Open',        color: '#A46F37', tone: 't-brown' },
  in_progress: { label: 'In Progress', color: '#6F303A', tone: 't-red' },
  resolved:    { label: 'Resolved',    color: '#B0AF6A', tone: 't-olive' },
  closed:      { label: 'Closed',      color: '#937D64', tone: 't-gray' },
};

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

// ---- Component ----
export const Claims: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';

  // Data
  const [claims, setClaims] = useState<Claim[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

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
        const element = document.getElementById(`claim-${highlight}`);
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
  useEffect(() => { loadClaims(); }, [clientId, companyId, statusFilter]);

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
      await loadClaims();
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  const loadClaims = async () => {
    try {
      const filters: any = {};
      if (clientId) filters.client_id = clientId;
      if (companyId) filters.company_id = companyId;
      if (statusFilter) filters.status = statusFilter;

      const response = await apiService.getClaims(filters);
      if (response.success) {
        const data = Array.isArray(response.data) ? response.data : [];
        setClaims(data);
      }
    } catch {
      setError(tr('Errore nel caricamento dei reclami'));
    }
  };

  // ---- Actions ----
  const handleDelete = async (claimId: string) => {
    if (!window.confirm(tr('Eliminare questo reclamo?'))) return;
    try {
      await apiService.deleteClaim(claimId);
      setSuccess(tr('Reclamo eliminato'));
      loadClaims();
    } catch (err: any) {
      setError(err?.response?.data?.error || tr("Errore nell'eliminazione del reclamo"));
    }
  };

  const handleStatusChange = async (claimId: string, newStatus: string) => {
    try {
      await apiService.updateClaim(claimId, { status: newStatus });
      setClaims(prev => prev.map(c => c.id === claimId ? { ...c, status: newStatus as Claim['status'] } : c));
    } catch {
      setError(tr("Errore nell'aggiornamento dello stato"));
    }
  };

  const canDeleteClaim = (claim: Claim) => {
    if (isAdmin) return true;
    return (claim as any).created_by_user_id === user?.id;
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
    let open = 0, inProgress = 0, resolved = 0, closed = 0;
    for (const c of claims) {
      if (c.status === 'open') open++;
      else if (c.status === 'in_progress') inProgress++;
      else if (c.status === 'resolved') resolved++;
      else if (c.status === 'closed') closed++;
    }
    return { open, inProgress, resolved, closed };
  }, [claims]);

  // ---- Export ----
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters: any = {};
      if (clientId) filters.client_id = clientId;
      if (companyId) filters.company_id = companyId;
      if (statusFilter) filters.status = statusFilter;
      const blob = format === 'pdf'
        ? await apiService.exportClaimsPdf(filters)
        : await apiService.exportClaimsExcel(filters);
      downloadBlob(blob, `claims-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="claims-page rsl-claims"><div className="rsl-loading">{tr('Caricamento reclami...')}</div></div>;
  }

  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="claims-page rsl-claims">
      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{claims.length !== 1 ? tr('{n} reclami', { n: claims.length }) : tr('1 reclamo')}</span>
          </div>
          <h1 className="pd-title">{t('page.claims')}</h1>
          <p className="pd-subtitle">{tr('Gestisci i reclami dei clienti e la loro risoluzione')}</p>
        </div>
        <div className="rsl-hero-actions">
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-primary" onClick={() => navigate('/claims/new')}>
            + {tr('Nuovo reclamo')}
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="rsl-alert rsl-alert-error">{error}</div>}
      {success && <div className="rsl-alert rsl-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent(STATUS_CONFIG.open.color)}>
          <span>{tr('Aperti')}</span><strong>{kpis.open}</strong>
        </div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.in_progress.color)}>
          <span>{tr('In corso')}</span><strong>{kpis.inProgress}</strong>
        </div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.resolved.color)}>
          <span>{tr('Risolti')}</span><strong>{kpis.resolved}</strong>
        </div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.closed.color)}>
          <span>{tr('Chiusi')}</span><strong>{kpis.closed}</strong>
        </div>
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
          <option value="open">{tr('Aperto')}</option>
          <option value="in_progress">{tr('In corso')}</option>
          <option value="resolved">{tr('Risolto')}</option>
          <option value="closed">{tr('Chiuso')}</option>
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
      {claims.length > 0 && (
        <div className="rsl-count">
          {claims.length !== 1 ? tr('{n} reclami', { n: claims.length }) : tr('1 reclamo')}
        </div>
      )}

      {claims.length === 0 ? (
        <div className="rsl-empty">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
          <strong>{tr('Nessun reclamo trovato')}</strong>
          <div>{tr('Prova a modificare i filtri o crea un nuovo reclamo')}</div>
        </div>
      ) : (
        <div className="rsl-cards">
          {claims.map(claim => {
            const movementCount = claim.movements?.length || 0;
            const cfg = STATUS_CONFIG[claim.status as ClaimStatus] || STATUS_CONFIG.closed;

            return (
              <div
                key={claim.id}
                id={`claim-${claim.id}`}
                className={`rsl-card${highlightId === claim.id ? ' highlighted' : ''}`}
                style={{ '--rsl-stripe': cfg.color, '--rsl-facts': 2 } as React.CSSProperties}
                role="button"
                tabIndex={0}
                onDoubleClick={() => navigate(`/claims/${claim.id}`)}
                onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) navigate(`/claims/${claim.id}`); }}
              >
                <div className="rsl-card-main">
                  <div className="rsl-card-top">
                    <span className="rsl-card-code">{formatDate(claim.date)}</span>
                    <select
                      className={`rsl-status ${cfg.tone}`}
                      value={claim.status}
                      onChange={e => { e.stopPropagation(); handleStatusChange(claim.id, e.target.value); }}
                      onClick={e => e.stopPropagation()}
                      onDoubleClick={e => e.stopPropagation()}
                    >
                      <option value="open">{tr('Aperto')}</option>
                      <option value="in_progress">{tr('In corso')}</option>
                      <option value="resolved">{tr('Risolto')}</option>
                      <option value="closed">{tr('Chiuso')}</option>
                    </select>
                  </div>
                  <div className="rsl-card-title">{claim.client?.name || getClientName(claim.client_id)}</div>
                </div>
                <dl className="rsl-card-facts">
                  <div><dt>{tr('Fornitore')}</dt><dd>{claim.company?.name || getCompanyName(claim.company_id)}</dd></div>
                  <div><dt>{tr('Movimenti')}</dt><dd>{movementCount}</dd></div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <dt>{tr('Commenti')}</dt>
                    <dd style={{ color: 'var(--color-text-secondary)', fontSize: '0.84rem' }}>
                      {claim.comments ? (claim.comments.length > 120 ? claim.comments.substring(0, 120) + '…' : claim.comments) : '-'}
                    </dd>
                  </div>
                </dl>
                <div className="rsl-card-bottom">
                  <div className="rsl-actions" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                    <button className="rsl-btn primary" onClick={() => navigate(`/claims/${claim.id}`)}>
                      {tr('Visualizza')}
                    </button>
                    <button className="rsl-btn" onClick={() => navigate(`/claims/${claim.id}/edit`)}>
                      {tr('Modifica')}
                    </button>
                    {canDeleteClaim(claim) && (
                      <button className="rsl-btn delete" onClick={() => handleDelete(claim.id)}>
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

export default Claims;
