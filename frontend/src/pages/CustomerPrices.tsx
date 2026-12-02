import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiService } from '../services/api';
import { fmtNum } from '../utils/numberFormat';
import { KIND_LABELS, fmtPrice, fmtDate, totalQty, sourceLabel } from './customerPriceShared';
import '../styles/ProjectDetail.css';
import '../styles/CustomerPrices.css';
import { useT, tr } from '../i18n';
import { PriceTypeBadge } from '../utils/priceTypes';

/* ========================================
   PREZZI CLIENTI — search across all clients + list of client cards
   ======================================== */

interface OverviewClient {
  id: string; name: string; country: string; city: string | null;
  purchases: number; net_prices: number; offers: number; notes: number; invoices: number;
  last_date: string | null; suppliers: string[];
}

const SORTS: Record<string, { label: string; fn: (a: any, b: any) => number }> = {
  product: { label: 'Prodotto', fn: (a, b) => `${a.series || ''} ${a.article || ''} ${a.size || ''}`.localeCompare(`${b.series || ''} ${b.article || ''} ${b.size || ''}`) },
  price_asc: { label: 'Prezzo crescente', fn: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) },
  price_desc: { label: 'Prezzo decrescente', fn: (a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity) },
  client: { label: 'Cliente', fn: (a, b) => (a.client_name || '').localeCompare(b.client_name || '') },
  date: { label: 'Più recenti', fn: (a, b) => (b.date || '').localeCompare(a.date || '') },
};

export const CustomerPrices: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [overview, setOverview] = useState<{ clients: OverviewClient[]; invoice_start: string; can_edit: boolean } | null>(null);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [allClients, setAllClients] = useState<{ id: string; name: string; country: string }[]>([]);
  const [error, setError] = useState('');

  const [q, setQ] = useState(params.get('q') || '');
  const [companyId, setCompanyId] = useState(params.get('company') || '');
  const [kind, setKind] = useState(params.get('kind') || '');
  const [sort, setSort] = useState('product');
  const [results, setResults] = useState<{ rows: any[]; stats: any } | null>(null);
  const [searching, setSearching] = useState(false);
  const [clientFilter, setClientFilter] = useState('');
  const [onlyToVerify, setOnlyToVerify] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    apiService.getCustomerPriceOverview()
      .then(r => r.success ? setOverview(r.data) : setError(r.error || tr('Errore')))
      .catch(e => setError(e?.response?.data?.error || tr('Impossibile caricare i Prezzi clienti')));
    apiService.getCompanies()
      .then(r => r.success && setCompanies((r.data || []).map((c: any) => ({ id: c.id, name: c.name })).sort((a: any, b: any) => a.name.localeCompare(b.name))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (overview?.can_edit) {
      apiService.getClients()
        .then(r => r.success && setAllClients((r.data || []).slice().sort((a: any, b: any) => a.name.localeCompare(b.name))))
        .catch(() => {});
    }
  }, [overview?.can_edit]);

  const active = q.trim().length >= 2 || !!companyId || !!kind;

  // Debounced search, kept in the URL so "back" from a card returns to the same results
  useEffect(() => {
    const next: Record<string, string> = {};
    if (q.trim()) next.q = q.trim();
    if (companyId) next.company = companyId;
    if (kind) next.kind = kind;
    setParams(next, { replace: true });
    if (!active) { setResults(null); setSearching(false); return; }
    const my = ++seq.current;
    setSearching(true);
    const t = setTimeout(() => {
      apiService.searchCustomerPrices({ q: q.trim() || undefined, company_id: companyId || undefined, kind: kind || undefined })
        .then(r => { if (my === seq.current) setResults(r.success ? r.data : null); })
        .catch(() => { if (my === seq.current) setResults(null); })
        .finally(() => { if (my === seq.current) setSearching(false); });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, companyId, kind]);

  const rows = useMemo(() => (results?.rows || []).filter(r => !onlyToVerify || r.price_type === 'da_verificare').sort(SORTS[sort].fn), [results, sort, onlyToVerify]);
  const stats = results?.stats;

  const visibleClients = useMemo(() => {
    const f = clientFilter.trim().toLowerCase();
    return (overview?.clients || []).filter(c => !f || c.name.toLowerCase().includes(f)
      || (c.country || '').toLowerCase().includes(f) || c.suppliers.some(s => s.toLowerCase().includes(f)));
  }, [overview, clientFilter]);

  const withoutCard = useMemo(() => {
    const has = new Set((overview?.clients || []).map(c => c.id));
    return allClients.filter(c => !has.has(c.id));
  }, [allClients, overview]);

  return (
    <div className="cp-page pd-page">
      <header className="pd-hero cp-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            {overview && <span className="pd-chip pd-chip-code">{tr('{n} schede clienti', { n: fmtNum(overview.clients.length) })}</span>}
            {overview?.invoice_start && <span className="pd-chip pd-chip-soft">{tr('Fatture dal {date}', { date: fmtDate(overview.invoice_start) })}</span>}
          </div>
          <h1 className="pd-title">{t('menu.customer-prices')}</h1>
          <p className="pd-subtitle">
            {tr('Quanto pagano i clienti ogni prodotto: storico dai file Excel e dalle fatture caricate in Amministrazione.')}
          </p>
        </div>
        {!active && overview?.can_edit && (
          <select className="cp-new-select" value="" onChange={e => e.target.value && navigate(`/prezzi-clienti/${e.target.value}`)} aria-label={tr('Nuova scheda cliente…')}>
            <option value="">+ {tr('Nuova scheda cliente…')}</option>
            {withoutCard.map(c => <option key={c.id} value={c.id}>{c.name}{c.country ? ` (${c.country})` : ''}</option>)}
          </select>
        )}
      </header>

      <section className="cpr-search">
        <div className="cpr-search-main">
          <svg className="cpr-search-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
          <input
            className="cpr-search-input"
            placeholder={tr('Cerca un prodotto: serie, colore, finitura, formato… es. aspen 60x120')}
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          {q && <button className="cpr-search-clear" onClick={() => setQ('')} aria-label={tr('Cancella')}>✕</button>}
        </div>
        <div className="cpr-search-filters">
          <select className="cp-input" value={companyId} onChange={e => setCompanyId(e.target.value)}>
            <option value="">{tr('Tutti i fornitori')}</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="cp-segment">
            {[['', 'Tutto'], ['purchase', 'Acquistato'], ['net_price', 'Listini netti'], ['offer', 'Offerte'], ['cited', 'Prezzi nei testi'], ['invoice', 'Fatture']].map(([k, l]) => (
              <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{tr(l)}</button>
            ))}
          </div>
        </div>
      </section>

      {error && <div className="cp-alert">{error}</div>}

      {active ? (
        <section className="cp-results">
          <div className="cp-stats pd-kpis">
            <Stat label={tr('Clienti')} value={stats ? fmtNum(stats.clients) : '—'} accent="var(--pantone-tibetan-red)" />
            <Stat label={tr('Righe trovate')} value={stats ? fmtNum(stats.rows) : '—'} accent="var(--pantone-tigers-eye)" />
            <Stat label={tr('Prezzo minimo')} value={fmtPrice(stats?.min)} tone="low" accent="var(--pantone-palm)" />
            <Stat label={tr('Prezzo medio')} value={fmtPrice(stats?.avg)} accent="var(--pantone-sudan-brown)" />
            <Stat label={tr('Prezzo massimo')} value={fmtPrice(stats?.max)} tone="high" accent="var(--pantone-spice-route)" />
          </div>
          <div className="cp-results-head">
            <span className="cp-muted">
              {searching ? tr('Ricerca in corso…') : rows.length ? `${tr('{n} risultati', { n: fmtNum(rows.length) })}${stats?.truncated ? ' ' + tr('(mostrati i primi)') : ''}` : tr('Nessun risultato')}
              {rows.length > 0 && ' · ' + tr('minimo, medio e massimo non contano offerte e prezzi nei testi')}
            </span>
            <label className="cp-sort">
              <input type="checkbox" checked={onlyToVerify} onChange={e => setOnlyToVerify(e.target.checked)} style={{ width: 'auto' }} />
              {tr('Solo prezzi da verificare')}
            </label>
            <label className="cp-sort">{tr('Ordina per')}
              <select className="cp-input" value={sort} onChange={e => setSort(e.target.value)}>
                {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{tr(s.label)}</option>)}
              </select>
            </label>
          </div>
          {rows.length > 0 && (
            <div className="cp-table-wrap">
              <table className="cp-table">
                <thead>
                  <tr>
                    <th>{tr('Cliente')}</th><th>{tr('Fornitore')}</th><th>{tr('Serie')}</th><th>{tr('Articolo')}</th><th>{tr('Finitura')}</th><th>{tr('Formato')}</th><th>{tr('Spess.')}</th>
                    <th className="num">{tr('Prezzo')}</th><th>{tr('Fonte')}</th><th>{tr('Data')}</th><th className="num">{tr('Quantità')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} className="cp-row-link" onClick={() => navigate(`/prezzi-clienti/${r.client_id}`)}>
                      <td className="cp-client-cell"><div className="cp-strong">{r.client_name}</div>{r.client_country && <div className="cp-muted">{r.client_country}</div>}</td>
                      <td>{r.company_name || r.supplier_name || '—'}</td>
                      <td>{r.series || '—'}</td>
                      <td>{r.article || (r.kind === 'cited' ? <span className="cp-muted cp-note-inline" title={r.notes}>{r.notes}</span> : '—')}{r.article_code && <div className="cp-muted">{r.article_code}</div>}</td>
                      <td>{r.finish || '—'}</td>
                      <td className="nowrap">{r.size || '—'}</td>
                      <td className="nowrap">{r.thickness || '—'}</td>
                      <td className="num">
                        <PriceCell price={r.price} min={stats?.min} max={stats?.max} muted={r.kind === 'offer' || r.kind === 'cited'} unit={r.unit} />
                        {r.project_price != null && <div className="cp-muted">{tr('progetto {price}', { price: fmtPrice(r.project_price) })}</div>}
                      </td>
                      <td><span className={`cp-badge cp-badge-${r.kind}`}>{sourceLabel(r)}</span><div><PriceTypeBadge type={r.price_type} promo={r.promo_name} /></div></td>
                      <td className="nowrap">{fmtDate(r.date)}</td>
                      <td className="num nowrap">{r.quantities ? `${fmtNum(totalQty(r.quantities))} ${r.unit || ''}` : r.quantity_text || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="cp-clients">
          <div className="cp-clients-head">
            <h2>{tr('Schede clienti')} {overview && <span className="cp-count">{overview.clients.length}</span>}</h2>
            <div className="cp-clients-tools">
              <input className="cp-input" placeholder={tr('Filtra per cliente, nazione o fornitore')} value={clientFilter} onChange={e => setClientFilter(e.target.value)} />
            </div>
          </div>
          {!overview && !error && <div className="cp-empty">{tr('Caricamento…')}</div>}
          {overview && !visibleClients.length && (
            <div className="cp-empty">
              {overview.clients.length ? tr('Nessun cliente corrisponde al filtro.') : overview.can_edit
                ? tr('Ancora nessuna scheda. Scegli un cliente da "Nuova scheda cliente" e carica il suo file Excel o inserisci le righe a mano.')
                : tr('Non ci sono ancora schede prezzi per i tuoi clienti.')}
            </div>
          )}
          <div className="cp-client-grid">
            {visibleClients.map(c => (
              <button key={c.id} className="cp-client-card" onClick={() => navigate(`/prezzi-clienti/${c.id}`)}>
                <div className="cp-client-top">
                  <span className="cp-avatar">{c.name.slice(0, 2).toUpperCase()}</span>
                  <div className="cp-client-name">
                    <strong>{c.name}</strong>
                    <span>{[c.city, c.country].filter(Boolean).join(', ')}</span>
                  </div>
                </div>
                <div className="cp-client-counts">
                  <Count n={c.purchases + c.invoices} label={tr(KIND_LABELS.purchase)} />
                  <Count n={c.net_prices} label={tr(KIND_LABELS.net_price)} />
                  <Count n={c.offers} label={tr(KIND_LABELS.offer)} />
                  <Count n={c.notes} label={tr('Note')} />
                </div>
                <div className="cp-chips">
                  {c.suppliers.slice(0, 5).map(s => <span key={s} className="cp-chip">{s}</span>)}
                  {c.suppliers.length > 5 && <span className="cp-chip">+{c.suppliers.length - 5}</span>}
                </div>
                <div className="cp-client-foot">{tr('Ultimo movimento: {date}', { date: fmtDate(c.last_date) })}</div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; tone?: 'low' | 'high'; accent?: string }> = ({ label, value, tone, accent }) => (
  <div className={`cp-stat pd-kpi ${tone ? `cp-stat-${tone}` : ''}`} style={accent ? { '--pd-accent': accent } as React.CSSProperties : undefined}>
    <span>{label}</span>
    <strong>{value}</strong>
  </div>
);

const Count: React.FC<{ n: number; label: string }> = ({ n, label }) => (
  <div className={`cp-countbox ${n ? '' : 'zero'}`}><strong>{fmtNum(n)}</strong><span>{label}</span></div>
);

/** Price with a small bar showing where it sits between the lowest and the highest found. */
const PriceCell: React.FC<{ price: number | null; min?: number | null; max?: number | null; muted?: boolean; unit?: string | null }> = ({ price, min, max, muted, unit }) => {
  if (price == null) return <span className="cp-muted">—</span>;
  const pos = min != null && max != null && max > min ? (price - min) / (max - min) : null;
  return (
    <div className={`cp-price ${muted ? 'muted' : ''}`}>
      <span className="cp-price-value"><strong>{fmtPrice(price)}</strong>{unit && <small>/{unit}</small>}</span>
      {pos !== null && !muted && (
        <span className="cp-pricebar" title={tr('Posizione tra il prezzo minimo e il massimo trovati')}><span style={{ left: `${Math.max(0, Math.min(1, pos)) * 100}%` }} /></span>
      )}
    </div>
  );
};

export default CustomerPrices;
