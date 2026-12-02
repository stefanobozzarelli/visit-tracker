import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { config } from '../config';
import { Offer, Client, Company } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/Offers.css';
import { fmtNum } from '../utils/numberFormat';
import { useT } from '../i18n';
import { offerItemPriceType } from '../utils/priceTypes';

const API_BASE_URL = config.API_BASE_URL;

// ---- Status helpers ----
type OfferStatusKey = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';

// Labels come from the texts: t('offers.status.' + key)
const STATUS_CONFIG: Record<OfferStatusKey, { color: string }> = {
  draft:    { color: '#b0b0b0' },
  sent:     { color: '#3498DB' },
  accepted: { color: '#2ECC71' },
  rejected: { color: '#E74C3C' },
  expired:  { color: '#8B7D6E' },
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
      return clientName.includes(q) || companyName.includes(q) || status.includes(q) || notes.includes(q);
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
    return <div className="off-page"><div className="off-loading">{t('offers.loading')}</div></div>;
  }

  return (
    <div className="off-page">
      {/* Header */}
      <div className="off-header">
        <div className="off-header-left">
          <h1>{t('page.offers')}</h1>
          <p className="off-header-subtitle">{t('offers.subtitle')}</p>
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
          <button className="off-btn-new" onClick={() => navigate('/offers/new')}>
            {t('offers.new')}
          </button>
        </div>
      </div>

      {/* Alerts */}
      {error && <div className="off-alert off-alert-error">{error}</div>}
      {success && <div className="off-alert off-alert-success">{success}</div>}

      {/* KPI row */}
      <div className="off-kpi-row">
        <div className="off-kpi kpi-total">
          <div className="off-kpi-icon blue">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          </div>
          <div className="off-kpi-body">
            <div className="off-kpi-value">{fmtNum(kpis.total)}</div>
            <div className="off-kpi-label">{t('common.total')}</div>
          </div>
        </div>
        <div className="off-kpi kpi-draft">
          <div className="off-kpi-icon gray">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </div>
          <div className="off-kpi-body">
            <div className="off-kpi-value">{kpis.draft}</div>
            <div className="off-kpi-label">{t('offers.status.draft')}</div>
          </div>
        </div>
        <div className="off-kpi kpi-sent">
          <div className="off-kpi-icon blue">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
          </div>
          <div className="off-kpi-body">
            <div className="off-kpi-value">{kpis.sent}</div>
            <div className="off-kpi-label">{t('offers.status.sent')}</div>
          </div>
        </div>
        <div className="off-kpi kpi-accepted">
          <div className="off-kpi-icon green">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
          </div>
          <div className="off-kpi-body">
            <div className="off-kpi-value">{kpis.accepted}</div>
            <div className="off-kpi-label">{t('offers.status.accepted')}</div>
          </div>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="off-toolbar">
        <div className="off-filters-row">
          <select
            className={`off-filter-select${clientId ? ' active' : ''}`}
            value={clientId}
            onChange={e => setClientId(e.target.value)}
          >
            <option value="">{t('common.all-clients')}</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <select
            className={`off-filter-select${companyId ? ' active' : ''}`}
            value={companyId}
            onChange={e => setCompanyId(e.target.value)}
          >
            <option value="">{t('common.all-suppliers')}</option>
            {(isAdmin || userAreaCompanyIds.length === 0 ? companies : companies.filter(c => userAreaCompanyIds.includes(c.id))).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <select
            className={`off-filter-select${statusFilter ? ' active' : ''}`}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="">{t('common.all-statuses')}</option>
            {STATUS_KEYS.map(k => <option key={k} value={k}>{t('offers.status.' + k)}</option>)}
          </select>

          <input
            type="text"
            className="off-search-input"
            placeholder={t('common.search')}
            value={localSearch}
            onChange={e => setLocalSearch(e.target.value)}
          />

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: '0.85rem' }}>
            <input type="checkbox" checked={onlyToVerify} onChange={e => setOnlyToVerify(e.target.checked)} style={{ width: 'auto' }} />
            {t('Solo prezzi da verificare')}
          </label>

          {(clientId || companyId || statusFilter || localSearch || onlyToVerify) && (
            <button
              type="button"
              className="off-reset-btn"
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
      </div>

      {/* AI Search */}
      <form className="off-toolbar" style={{ marginTop: '0.5rem' }} onSubmit={handleNlpSearch}>
        <div className="off-filters-row">
          <input
            type="text"
            className="off-search-input"
            style={{ flex: 1 }}
            placeholder={t('offers.ai-placeholder')}
            value={nlpQuery}
            onChange={e => setNlpQuery(e.target.value)}
          />
          <button
            type="submit"
            disabled={nlpSearching || !nlpQuery.trim()}
            className="off-btn-new"
            style={{ opacity: nlpSearching || !nlpQuery.trim() ? 0.5 : 1 }}
          >
            {nlpSearching ? t('common.searching') : t('common.ai-search')}
          </button>
          {nlpResults !== null && (
            <button type="button" className="off-reset-btn" onClick={clearNlpSearch}>
              {t('common.clear')}
            </button>
          )}
        </div>
      </form>

      {/* Table */}
      <div className="off-table-wrap">
        {filteredOffers.length > 0 && (
          <div className="off-result-count">
            {filteredOffers.length === 1 ? t('offers.count-one') : t('offers.count', { n: filteredOffers.length })}{nlpResults !== null ? t('offers.ai-results') : ''}
          </div>
        )}

        {filteredOffers.length === 0 ? (
          <div className="off-empty">
            <div className="off-empty-icon">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
            </div>
            <div className="off-empty-text">{t('offers.empty')}</div>
            <div className="off-empty-hint">{t('offers.empty-hint')}</div>
          </div>
        ) : (
          <div className="off-table-scroll">
            <table className="off-table">
              <thead>
                <tr>
                  <th style={{ width: '9%' }}>{t('common.date')}</th>
                  <th style={{ width: '14%' }}>{t('common.client')}</th>
                  <th style={{ width: '14%' }}>{t('common.supplier')}</th>
                  <th style={{ width: '9%' }}>{t('common.status')}</th>
                  <th style={{ width: '5%' }}>{t('offers.items')}</th>
                  <th style={{ width: '10%' }}>{t('common.total')}</th>
                  <th style={{ width: '4%' }}>{t('common.files')}</th>
                  <th style={{ width: '9%' }}>{t('offers.valid-until')}</th>
                  <th style={{ width: '1%' }}>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredOffers.map(offer => {
                  const itemCount = offer.items?.length || 0;
                  const statusKey: OfferStatusKey = STATUS_CONFIG[offer.status as OfferStatusKey] ? offer.status as OfferStatusKey : 'draft';
                  const statusCfg = STATUS_CONFIG[statusKey];

                  return (
                    <tr key={offer.id} id={`offer-${offer.id}`} className={highlightId === offer.id ? 'highlighted' : ''} onDoubleClick={() => navigate(`/offers/${offer.id}`)} style={{ cursor: 'pointer' }}>
                      <td>{formatDate(offer.offer_date)}</td>
                      <td>
                        <div className="off-name">
                          {offer.client?.name || getClientName(offer.client_id || '')}
                        </div>
                      </td>
                      <td>
                        <div className="off-name">
                          {offer.company?.name || getCompanyName(offer.company_id || '')}
                        </div>
                      </td>
                      <td>
                        <span
                          className="off-status-badge"
                          style={{
                            background: `${statusCfg.color}18`,
                            color: statusCfg.color,
                            borderColor: `${statusCfg.color}33`,
                          }}
                        >
                          <span className="off-status-dot" style={{ backgroundColor: statusCfg.color }} />
                          {t('offers.status.' + statusKey)}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>{itemCount}</td>
                      <td style={{ fontWeight: 600 }}>
                        {offer.total_amount != null ? `${offer.currency || '\u20AC'} ${fmtNum(offer.total_amount, { minimumFractionDigits: 2 })}` : '-'}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {(offer.attachments?.length || 0) > 0 ? (
                          <span
                            style={{ cursor: 'pointer', color: 'var(--color-info)', fontSize: '0.8125rem' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/offers/${offer.id}`);
                            }}
                            title={(offer.attachments || []).map((a: any) => a.filename).join(', ')}
                          >
                            📎 {offer.attachments!.length}
                          </span>
                        ) : '-'}
                      </td>
                      <td>{offer.valid_until ? formatDate(offer.valid_until) : '-'}</td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="off-actions">
                          <button
                            className="off-action-btn primary"
                            onClick={() => navigate(`/offers/${offer.id}`)}
                          >
                            {t('common.view')}
                          </button>
                          <button
                            className="off-action-btn"
                            onClick={() => navigate(`/offers/${offer.id}/edit`)}
                          >
                            {t('common.edit')}
                          </button>
                          {canDeleteOffer(offer) && (
                            <button
                              className="off-action-btn danger"
                              onClick={() => setDeleteTarget(offer)}
                            >
                              {t('common.delete')}
                            </button>
                          )}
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
