import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, Company, Showroom, ShowroomStatus } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/Showrooms.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/Showrooms.css';
import { fmtNum } from '../utils/numberFormat';
import { useT, tr } from '../i18n';

// ---- Status helpers ----
const STATUS_CONFIG: Record<ShowroomStatus, { label: string; color: string; tone: string }> = {
  open:    { label: 'In attività', color: '#B0AF6A', tone: 't-olive' },
  closed:  { label: 'Chiuso',  color: '#937D64', tone: 't-gray' },
  opening: { label: 'In apertura', color: '#A46F37', tone: 't-brown' },
  none:    { label: 'Nessuno', color: '#C7C4C1', tone: '' },
};

const TYPE_LABELS: Record<string, string> = {
  shop_in_shop: 'Shop in Shop',
  dedicated: 'Dedicato',
};

// ---- Component ----
export const Showrooms: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';

  // Data
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  // Filters
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [citySearch, setCitySearch] = useState('');

  // Highlight
  const [highlightClientId, setHighlightClientId] = useState<string | null>(null);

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

  // Highlight from URL
  useEffect(() => {
    const hc = searchParams.get('highlightClient');
    if (hc) {
      setHighlightClientId(hc);
      const t = setTimeout(() => setHighlightClientId(null), 5000);
      return () => clearTimeout(t);
    }
  }, [searchParams]);

  // ---- Data loading ----
  useEffect(() => { loadData(); }, []);
  useEffect(() => { loadShowrooms(); }, [clientId, companyId, statusFilter, areaFilter]);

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
      await loadShowrooms();
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  const loadShowrooms = async () => {
    try {
      const filters: any = {};
      if (clientId) filters.clientId = clientId;
      if (companyId) filters.companyId = companyId;
      if (statusFilter) filters.status = statusFilter;
      if (areaFilter) filters.area = areaFilter;

      const response = await apiService.getShowrooms(filters);
      if (response.success) {
        const data = Array.isArray(response.data) ? response.data : [];
        setShowrooms(data);
      }
    } catch {
      setError(tr('Errore nel caricamento degli showroom'));
    }
  };

  // ---- Actions ----
  const handleDelete = async (showroomId: string) => {
    if (!window.confirm(tr('Eliminare questo showroom?'))) return;
    try {
      await apiService.deleteShowroom(showroomId);
      setSuccess(tr('Showroom eliminato'));
      loadShowrooms();
    } catch {
      setError(tr('Errore nell\'eliminazione dello showroom'));
    }
  };

  // ---- Computed data ----
  const getClientName = useCallback((id: string) => {
    return clients.find(c => c.id === id)?.name || '-';
  }, [clients]);

  const getCompanyName = useCallback((id: string) => {
    return companies.find(c => c.id === id)?.name || '-';
  }, [companies]);

  // Filter by city locally
  const filteredShowrooms = useMemo(() => {
    if (!citySearch.trim()) return showrooms;
    const q = citySearch.trim().toLowerCase();
    return showrooms.filter(s => s.city?.toLowerCase().includes(q));
  }, [showrooms, citySearch]);

  // Unique areas for filter dropdown
  const areas = useMemo(() => {
    const set = new Set<string>();
    showrooms.forEach(s => { if (s.area) set.add(s.area); });
    return [...set].sort();
  }, [showrooms]);

  // KPIs
  const kpis = useMemo(() => {
    let open = 0, closed = 0, opening = 0, none = 0, totalSqm = 0;
    for (const s of showrooms) {
      if (s.status === 'open') open++;
      else if (s.status === 'closed') closed++;
      else if (s.status === 'opening') opening++;
      else none++;
      if (s.sqm) totalSqm += s.sqm;
    }
    return { open, closed, opening, none, total: showrooms.length, totalSqm };
  }, [showrooms]);

  // ---- Export ----
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters: any = {};
      if (clientId) filters.clientId = clientId;
      if (companyId) filters.companyId = companyId;
      if (statusFilter) filters.status = statusFilter;
      if (areaFilter) filters.area = areaFilter;
      const blob = format === 'pdf'
        ? await apiService.exportShowroomsPdf(filters)
        : await apiService.exportShowroomsExcel(filters);
      downloadBlob(blob, `showrooms-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="sr-page rsl-showrooms"><div className="rsl-loading">{tr('Caricamento showroom...')}</div></div>;
  }

  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="sr-page rsl-showrooms">
      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('{n} showroom', { n: filteredShowrooms.length })}</span>
          </div>
          <h1 className="pd-title">{t('page.showrooms')}</h1>
          <p className="pd-subtitle">{tr('Gestisci gli showroom')}</p>
        </div>
        <div className="rsl-hero-actions">
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-sm" onClick={() => navigate('/showrooms/map')}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            {tr('Vista mappa')}
          </button>
          <button className="pd-btn pd-btn-primary" onClick={() => navigate('/showrooms/new')}>
            {tr('+ Nuovo showroom')}
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="rsl-alert rsl-alert-error">{error}</div>}
      {success && <div className="rsl-alert rsl-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent('#6F303A')}><span>{tr('Totale')}</span><strong>{fmtNum(kpis.total)}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.open.color)}><span>{tr('In attività')}</span><strong>{kpis.open}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.closed.color)}><span>{tr('Chiuso')}</span><strong>{kpis.closed}</strong></div>
        <div className="pd-kpi" style={accent(STATUS_CONFIG.opening.color)}><span>{tr('In apertura')}</span><strong>{kpis.opening}</strong></div>
        <div className="pd-kpi" style={accent('#94CCCF')}><span>{tr('Mq totali')}</span><strong>{fmtNum(kpis.totalSqm)}</strong></div>
      </div>

      {/* Filter toolbar */}
      <div className="rsl-filters">
        <input
          type="text"
          placeholder={tr('Cerca città...')}
          value={citySearch}
          onChange={e => setCitySearch(e.target.value)}
        />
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
          <option value="open">{tr('In attività')}</option>
          <option value="closed">{tr('Chiuso')}</option>
          <option value="opening">{tr('In apertura')}</option>
          <option value="none">{tr('Nessuno')}</option>
        </select>
        <select
          className={areaFilter ? 'active' : ''}
          value={areaFilter}
          onChange={e => setAreaFilter(e.target.value)}
        >
          <option value="">{tr('Tutte le aree')}</option>
          {areas.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        {(clientId || companyId || statusFilter || areaFilter || citySearch) && (
          <button
            type="button"
            className="pd-btn pd-btn-sm"
            onClick={() => {
              setClientId('');
              setCompanyId('');
              setStatusFilter('');
              setAreaFilter('');
              setCitySearch('');
            }}
          >
            {tr('Azzera filtri')}
          </button>
        )}
      </div>

      {/* List */}
      {filteredShowrooms.length > 0 && (
        <div className="rsl-count">{tr('{n} showroom', { n: filteredShowrooms.length })}</div>
      )}

      {filteredShowrooms.length === 0 ? (
        <div className="rsl-empty">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          <strong>{tr('Nessuno showroom trovato')}</strong>
          <div>{tr('Prova a modificare i filtri o crea un nuovo showroom')}</div>
        </div>
      ) : (
        <div className="rsl-cards">
          {filteredShowrooms.map(sr => {
            const photoCount = (sr.albums || []).reduce((sum, a) => sum + (a.photos?.length || 0), 0);
            const isHighlighted = highlightClientId && sr.client_id === highlightClientId;
            const cfg = STATUS_CONFIG[sr.status];
            return (
              <div
                key={sr.id}
                className={`rsl-card${isHighlighted ? ' highlighted' : ''}`}
                style={{ '--rsl-stripe': cfg?.color || '#C7C4C1' } as React.CSSProperties}
                role="button"
                tabIndex={0}
                onDoubleClick={() => navigate(`/showrooms/${sr.id}`)}
                onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) navigate(`/showrooms/${sr.id}`); }}
              >
                <div className="rsl-card-main">
                  <div className="rsl-card-top">
                    <span className={`rsl-status ${cfg?.tone || 't-gray'}`}><i />{cfg ? tr(cfg.label) : sr.status}</span>
                    {sr.type && <span className="rsl-chip">{TYPE_LABELS[sr.type] ? tr(TYPE_LABELS[sr.type]) : sr.type}</span>}
                  </div>
                  <div className="rsl-card-title">{sr.name}</div>
                  <div className="rsl-card-sub">{[sr.city, sr.area].filter(Boolean).join(' / ') || '-'}</div>
                </div>
                <dl className="rsl-card-facts" style={{ '--rsl-facts': 3 } as React.CSSProperties}>
                  <div><dt>{tr('Cliente')}</dt><dd>{sr.client?.name || getClientName(sr.client_id)}</dd></div>
                  <div><dt>{tr('Fornitore')}</dt><dd>{sr.company?.name || (sr.company_id ? getCompanyName(sr.company_id) : '-')}</dd></div>
                  <div><dt>{tr('Foto')}</dt><dd>{photoCount || '-'}</dd></div>
                </dl>
                <div className="rsl-card-bottom">
                  <div className="rsl-card-values">
                    <div><span>{tr('Mq')}</span><strong>{sr.sqm ?? '-'}</strong></div>
                  </div>
                  <div className="rsl-actions" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                    <button className="rsl-btn primary" onClick={() => navigate(`/showrooms/${sr.id}`)}>
                      {tr('Visualizza')}
                    </button>
                    <button className="rsl-btn" onClick={() => navigate(`/showrooms/${sr.id}/edit`)}>
                      {tr('Modifica')}
                    </button>
                    {isAdmin && (
                      <button className="rsl-btn delete" onClick={() => handleDelete(sr.id)}>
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

export default Showrooms;
