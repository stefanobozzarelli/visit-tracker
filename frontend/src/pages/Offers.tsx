import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { config } from '../config';
import { Offer, Client, Company } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/Offers.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/Offers.css';
import { fmtNum } from '../utils/numberFormat';
import { useT } from '../i18n';
import { offerItemPriceType } from '../utils/priceTypes';
import { offerShowsTotal } from '../utils/offerTotal';
import { OfferLinesModal } from '../components/OfferLinesModal';

const API_BASE_URL = config.API_BASE_URL;

// ---- Status helpers ----
type OfferStatusKey = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';

// Labels come from the texts: t('offers.status.' + key)
const P_RED = '#6F303A', P_SPICE = '#AF6047', P_TIGER = '#937D64', P_PALM = '#B0AF6A';
const STATUS_CONFIG: Record<OfferStatusKey, { color: string; tone: string }> = {
  draft:    { color: '#C7C4C1', tone: 't-gray' },
  sent:     { color: P_SPICE,   tone: 't-spice' },
  accepted: { color: P_PALM,    tone: 't-olive' },
  rejected: { color: P_RED,     tone: 't-red' },
  expired:  { color: '#A46F37', tone: 't-brown' },
};
const STATUS_KEYS = Object.keys(STATUS_CONFIG) as OfferStatusKey[];

const formatDate = (d: string) => new Date(d).toLocaleDateString(document.documentElement.lang || 'it-IT');

// ---- Component ----
export const Offers: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';

  // Data
  const [offers, setOffers] = useState<Offer[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [userAreaCompanyIds, setUserAreaCompanyIds] = useState<string[]>([]);

  // Filters
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  // Offers with at least one line whose kind of price is still to be checked
  const [onlyToVerify, setOnlyToVerify] = useState(false);
  const [localSearch, setLocalSearch] = useState('');

  // AI Search
  const [nlpQuery, setNlpQuery] = useState('');
  const [nlpResults, setNlpResults] = useState<Offer[] | null>(null);
  const [nlpSearching, setNlpSearching] = useState(false);

  // UI
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<Offer | null>(null);
  // Window with all the lines of an offer
  const [linesOffer, setLinesOffer] = useState<Offer | null>(null);

  // Clear alerts
  useEffect(() => {
    if (success) {
      const tm = setTimeout(() => setSuccess(''), 4000);
      return () => clearTimeout(tm);
    }
  }, [success]);

  // Handle highlight from URL
  useEffect(() => {
    const highlight = searchParams.get('highlight');
    if (highlight) {
      setHighlightId(highlight);
      setTimeout(() => {
        const element = document.getElementById(`offer-${highlight}`);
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
      const tm = setTimeout(() => setError(''), 6000);
      return () => clearTimeout(tm);
    }
  }, [error]);

  // ---- Data loading ----
  useEffect(() => { loadData(); }, []);
  useEffect(() => { loadOffers(); }, [clientId, companyId, statusFilter]);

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
      if (!isAdmin) {
        try {
          const r = await apiService.getMyAreas();
          if (r.success && r.data) setUserAreaCompanyIds(r.data.companies?.map((c: any) => c.id) || []);
        } catch {}
      }
      await loadOffers();
    } catch {
      setError(t('common.error-loading'));
    } finally {
      setLoading(false);
    }
  };

  const loadOffers = async () => {
    try {
      const filters: any = {};
      if (clientId) filters.client_id = clientId;
      if (companyId) filters.company_id = companyId;
      if (statusFilter) filters.status = statusFilter;

      const response = await apiService.getOffers(filters);
      if (response.success) {
        const data = Array.isArray(response.data) ? response.data : [];
        setOffers(data);
      }
    } catch {
      setError(t('offers.error-loading'));
    }
  };

  // ---- Actions ----
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiService.deleteOffer(deleteTarget.id);
      setSuccess(t('offers.deleted'));
      setDeleteTarget(null);
      loadOffers();
    } catch (err: any) {
      setError(err?.response?.data?.error || t('offers.delete-error'));
      setDeleteTarget(null);
    }
  };

  const canDeleteOffer = (offer: Offer) => {
    if (isAdmin) return true;
    return offer.created_by_user_id === user?.id;
  };

  // ---- Computed data ----
  const getClientName = useCallback((id: string) => {
    return clients.find(c => c.id === id)?.name || '-';
  }, [clients]);

  const getCompanyName = useCallback((id: string) => {
    return companies.find(c => c.id === id)?.name || '-';
  }, [companies]);

  // Local search filter
  const filteredOffers = useMemo(() => {
    const all = nlpResults !== null ? nlpResults : offers;
    const baseList = onlyToVerify ? all.filter(o => (o.items || []).some((i: any) => offerItemPriceType(i) === 'da_verificare')) : all;
    if (!localSearch.trim()) return baseList;
    const q = localSearch.toLowerCase();
    return baseList.filter(o => {
      const clientName = (o.client?.name || getClientName(o.client_id || '')).toLowerCase();
      const companyName = (o.company?.name || getCompanyName(o.company_id || '')).toLowerCase();
      const status = o.status.toLowerCase();
      const notes = (o.notes || '').toLowerCase();
      const title = (o.title || '').toLowerCase();
      return title.includes(q) || clientName.includes(q) || companyName.includes(q) || status.includes(q) || notes.includes(q);
    });
  }, [offers, nlpResults, localSearch, onlyToVerify, getClientName, getCompanyName]);

  // KPIs
  const kpis = useMemo(() => {
    let total = offers.length, draft = 0, sent = 0, accepted = 0;
    for (const o of offers) {
      if (o.status === 'draft') draft++;
      else if (o.status === 'sent') sent++;
      else if (o.status === 'accepted') accepted++;
    }
    return { total, draft, sent, accepted };
  }, [offers]);

  // ---- Export ----
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters: any = {};
      if (clientId) filters.client_id = clientId;
      if (companyId) filters.company_id = companyId;
      if (statusFilter) filters.status = statusFilter;
      const blob = format === 'pdf'
        ? await apiService.exportOffersPdf(filters)
        : await apiService.exportOffersExcel(filters);
      downloadBlob(blob, `offers-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- NLP Search ----
  const handleNlpSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlpQuery.trim()) return;
    try {
      setNlpSearching(true);
      const token = localStorage.getItem('token');
      const res = await axios.post(
        `${API_BASE_URL}/search/offers`,
        { query: nlpQuery },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.data.success) {
        setNlpResults(res.data.data || []);
      }
    } catch {
      setError(t('common.ai-error'));
    } finally {
      setNlpSearching(false);
    }
  };

  const clearNlpSearch = () => {
    setNlpQuery('');
    setNlpResults(null);
  };

  // ---- Render ----
  if (loading) {
    return <div className="off-page rsl-offers"><div className="rsl-loading">{t('offers.loading')}</div></div>;
  }

  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);
  const hasFilters = !!(clientId || companyId || statusFilter || localSearch || onlyToVerify);

  return (
    <div className="off-page rsl-offers">
      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{filteredOffers.length === 1 ? t('offers.count-one') : t('offers.count', { n: filteredOffers.length })}</span>
            {nlpResults !== null && <span className="pd-chip pd-chip-soft">{t('common.ai-search')}</span>}
          </div>
          <h1 className="pd-title">{t('page.offers')}</h1>
          <p className="pd-subtitle">{t('offers.subtitle')}</p>
        </div>
        <div className="rsl-hero-actions">
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-primary" onClick={() => navigate('/offers/new')}>
            {t('offers.new')}
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="rsl-alert rsl-alert-error">{error}</div>}
      {success && <div className="rsl-alert rsl-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent(P_RED)}>
          <span>{t('common.total')}</span><strong>{fmtNum(kpis.total)}</strong>
        </div>
        <div className="pd-kpi" style={accent(P_TIGER)}>
          <span>{t('offers.status.draft')}</span><strong>{kpis.draft}</strong>
        </div>
        <div className="pd-kpi" style={accent(P_SPICE)}>
          <span>{t('offers.status.sent')}</span><strong>{kpis.sent}</strong>
        </div>
        <div className="pd-kpi" style={accent(P_PALM)}>
          <span>{t('offers.status.accepted')}</span><strong>{kpis.accepted}</strong>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="rsl-filters">
        <input
          type="text"
          placeholder={t('common.search')}
          value={localSearch}
          onChange={e => setLocalSearch(e.target.value)}
        />
        <select
          className={clientId ? 'active' : ''}
          value={clientId}
          onChange={e => setClientId(e.target.value)}
        >
          <option value="">{t('common.all-clients')}</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select
          className={companyId ? 'active' : ''}
          value={companyId}
          onChange={e => setCompanyId(e.target.value)}
        >
          <option value="">{t('common.all-suppliers')}</option>
          {(isAdmin || userAreaCompanyIds.length === 0 ? companies : companies.filter(c => userAreaCompanyIds.includes(c.id))).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select
          className={statusFilter ? 'active' : ''}
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
        >
          <option value="">{t('common.all-statuses')}</option>
          {STATUS_KEYS.map(k => <option key={k} value={k}>{t('offers.status.' + k)}</option>)}
        </select>
        <label className="rsl-check">
          <input type="checkbox" checked={onlyToVerify} onChange={e => setOnlyToVerify(e.target.checked)} />
          {t('Solo prezzi da verificare')}
        </label>
        {hasFilters && (
          <button
            type="button"
            className="pd-btn pd-btn-sm"
            onClick={() => {
              setClientId('');
              setCompanyId('');
              setStatusFilter('');
              setLocalSearch('');
              setOnlyToVerify(false);
            }}
          >
            {t('common.reset')}
          </button>
        )}
      </div>

      {/* AI Search */}
      <form className="rsl-filters" onSubmit={handleNlpSearch}>
        <input
          type="text"
          placeholder={t('offers.ai-placeholder')}
          value={nlpQuery}
          onChange={e => setNlpQuery(e.target.value)}
        />
        <button
          type="submit"
          disabled={nlpSearching || !nlpQuery.trim()}
          className="pd-btn pd-btn-primary pd-btn-sm"
        >
          {nlpSearching ? t('common.searching') : t('common.ai-search')}
        </button>
        {nlpResults !== null && (
          <button type="button" className="pd-btn pd-btn-sm" onClick={clearNlpSearch}>
            {t('common.clear')}
          </button>
        )}
      </form>

      {/* List */}
      {filteredOffers.length > 0 && (
        <div className="rsl-count">
          {filteredOffers.length === 1 ? t('offers.count-one') : t('offers.count', { n: filteredOffers.length })}{nlpResults !== null ? t('offers.ai-results') : ''}
        </div>
      )}

      {filteredOffers.length === 0 ? (
        <div className="rsl-empty">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
          <strong>{t('offers.empty')}</strong>
          <div>{t('offers.empty-hint')}</div>
        </div>
      ) : (
        <div className="rsl-cards">
          {filteredOffers.map(offer => {
            const itemCount = offer.items?.length || 0;
            const statusKey: OfferStatusKey = STATUS_CONFIG[offer.status as OfferStatusKey] ? offer.status as OfferStatusKey : 'draft';
            const statusCfg = STATUS_CONFIG[statusKey];
            const fileCount = offer.attachments?.length || 0;

            return (
              <div
                key={offer.id}
                id={`offer-${offer.id}`}
                className={`rsl-card${highlightId === offer.id ? ' highlighted' : ''}`}
                style={{ '--rsl-stripe': statusCfg.color } as React.CSSProperties}
                role="button"
                tabIndex={0}
                onDoubleClick={() => navigate(`/offers/${offer.id}`)}
                onKeyDown={e => { if (e.key === 'Enter') navigate(`/offers/${offer.id}`); }}
              >
                <div className="rsl-card-main">
                  <div className="rsl-card-top">
                    <span className="rsl-card-code">{formatDate(offer.offer_date)}</span>
                    <span className={`rsl-status ${statusCfg.tone}`}><i />{t('offers.status.' + statusKey)}</span>
                  </div>
                  <div className="rsl-card-title">{offer.client?.name || getClientName(offer.client_id || '')}</div>
                  {offer.title && (
                    <button
                      type="button"
                      className="rsl-offer-name"
                      onClick={e => { e.stopPropagation(); setLinesOffer(offer); }}
                      onDoubleClick={e => e.stopPropagation()}
                      title={t('Vedi la lista completa dell\'offerta')}
                    >
                      {offer.title}
                    </button>
                  )}
                </div>
                <dl className="rsl-card-facts">
                  <div><dt>{t('common.supplier')}</dt><dd>{offer.company?.name || getCompanyName(offer.company_id || '')}</dd></div>
                  <div><dt>{t('offers.items')}</dt><dd>{itemCount}</dd></div>
                  <div>
                    <dt>{t('common.files')}</dt>
                    <dd>
                      {fileCount > 0 ? (
                        <span
                          style={{ cursor: 'pointer', color: 'var(--pd-link)', fontWeight: 600 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/offers/${offer.id}`);
                          }}
                          title={(offer.attachments || []).map((a: any) => a.filename).join(', ')}
                        >
                          📎 {fileCount}
                        </span>
                      ) : '-'}
                    </dd>
                  </div>
                  <div><dt>{t('offers.valid-until')}</dt><dd>{offer.valid_until ? formatDate(offer.valid_until) : '-'}</dd></div>
                </dl>
                <div className="rsl-card-bottom">
                  <button
                    type="button"
                    className="rsl-card-values rsl-offer-summary"
                    onClick={e => { e.stopPropagation(); setLinesOffer(offer); }}
                    onDoubleClick={e => e.stopPropagation()}
                    title={t('Vedi la lista completa dell\'offerta')}
                  >
                    <div className="rsl-offer-title">
                      <span>{t('Note')}</span>
                      <em className={offer.notes ? '' : 'none'} title={offer.notes || ''}>{offer.notes || t('Vedi righe')}</em>
                    </div>
                    {offerShowsTotal(offer) && (
                      <div>
                        <span>{t('common.total')}</span>
                        <strong>{`${offer.currency || '€'} ${fmtNum(offer.total_amount || 0, { minimumFractionDigits: 2 })}`}</strong>
                      </div>
                    )}
                  </button>
                  <div className="rsl-actions" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                    <button className="rsl-btn primary" onClick={() => navigate(`/offers/${offer.id}`)}>
                      {t('common.view')}
                    </button>
                    <button className="rsl-btn" onClick={() => navigate(`/offers/${offer.id}/edit`)}>
                      {t('common.edit')}
                    </button>
                    {canDeleteOffer(offer) && (
                      <button className="rsl-btn delete" onClick={() => setDeleteTarget(offer)}>
                        {t('common.delete')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {linesOffer && <OfferLinesModal offer={linesOffer} onClose={() => setLinesOffer(null)} />}

      {/* Delete modal */}
      {deleteTarget && (
        <div className="off-modal-overlay" onClick={() => setDeleteTarget(null)}>
          <div className="off-modal" onClick={e => e.stopPropagation()}>
            <h3>{t('offers.delete-title')}</h3>
            <p>{t('offers.delete-text')}</p>
            <div className="off-modal-actions">
              <button className="off-modal-btn cancel" onClick={() => setDeleteTarget(null)}>{t('common.cancel')}</button>
              <button className="off-modal-btn danger" onClick={confirmDelete}>{t('common.delete')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Offers;
