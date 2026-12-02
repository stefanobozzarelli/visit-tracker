import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { LIFECYCLE_OPTIONS, LifecycleBadge } from '../utils/articleLifecycle';
import { apiService } from '../services/api';
import '../styles/Revenue.css';
import '../styles/Articles.css';
import '../styles/restyle/Articles.css';
import { fmtNum, itNumberFormat } from '../utils/numberFormat';
import { tr } from '../i18n';

/* ============================================================
   ARTICOLI — sales and prices of every single article,
   from invoice lines matched to the price lists by code
   ============================================================ */

const eur = (n: any, digits = 2) =>
  n === null || n === undefined ? '–' : itNumberFormat({ style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: digits }).format(Number(n));
const qty = (n: any) => (n === null || n === undefined ? '–' : itNumberFormat({ maximumFractionDigits: 2 }).format(Number(n)));
const pct = (n: any) => (n === null || n === undefined ? '–' : `${fmtNum(Number(n) * 100, { maximumFractionDigits: 1 })}%`);
const date = (d: any) => (d ? new Date(d).toLocaleDateString('it-IT') : '–');
const errorText = (err: any) => err?.response?.data?.error || err?.message || tr('Errore');

type View = 'articles' | 'unmatched' | 'eliminations';

export const ArticlesTab: React.FC = () => {
  const [companies, setCompanies] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [clientId, setClientId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [view, setView] = useState<View>('articles');
  const [summary, setSummary] = useState<any>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    Promise.all([apiService.getCompanies(), apiService.getClients()])
      .then(([c, cl]) => { setCompanies(c.data || []); setClients(cl.data || []); })
      .catch(console.error);
  }, []);

  const filters = useMemo(() => ({
    company_id: companyId || undefined,
    client_id: clientId || undefined,
    start_date: startDate || undefined,
    end_date: endDate || undefined,
  }), [companyId, clientId, startDate, endDate]);

  useEffect(() => {
    apiService.getArticlesSummary(filters).then(r => setSummary(r.data)).catch(console.error);
  }, [filters, reloadKey]);

  const matchedShare = summary && summary.lines ? summary.matched_lines / summary.lines : null;
  const revenueShare = summary && summary.revenue ? summary.matched_revenue / summary.revenue : null;

  return (
    <div className="revenue-tab-content art-page">
      <div className="revenue-filters">
        <select value={companyId} onChange={e => setCompanyId(e.target.value)}>
          <option value="">{tr('Tutte le Aziende')}</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={clientId} onChange={e => setClientId(e.target.value)}>
          <option value="">{tr('Tutti i Clienti')}</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} title={tr('Dal')} />
        <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} title={tr('Al')} />
      </div>

      {summary && (
        <div className="stats-kpi-row">
          <div className="stats-kpi-card">
            <div className="stats-kpi-value">{fmtNum(summary.catalogue_articles)}</div>
            <div className="stats-kpi-label">{tr('ARTICOLI A LISTINO')}</div>
          </div>
          <div className="stats-kpi-card">
            <div className="stats-kpi-value">{fmtNum(summary.articles_sold)}</div>
            <div className="stats-kpi-label">{tr('ARTICOLI VENDUTI')}</div>
          </div>
          <div className="stats-kpi-card" title={tr('{n} righe su {total} · {rev} su {totalRev}', { n: summary.matched_lines, total: summary.lines, rev: eur(summary.matched_revenue), totalRev: eur(summary.revenue) })}>
            <div className="stats-kpi-value">{pct(revenueShare)}</div>
            <div className="stats-kpi-label">{tr('FATTURATO RICONOSCIUTO A LISTINO')}</div>
            <div className="art-kpi-sub">{tr('{pct} delle righe', { pct: pct(matchedShare) })}</div>
          </div>
          <div className="stats-kpi-card">
            <div className="stats-kpi-value">{pct(summary.avg_discount)}</div>
            <div className="stats-kpi-label">{tr('SCONTO MEDIO SU LISTINO')}</div>
          </div>
        </div>
      )}

      {summary && summary.catalogue_articles === 0 && (
        <div className="pl-message pl-message-ok">
          {tr('Non ci sono ancora listini caricati. Caricali nella scheda')} <strong>{tr('Listini')}</strong>{tr(': le righe delle fatture verranno collegate agli articoli tramite il codice, anche per le fatture già caricate.')}
        </div>
      )}

      <div className="art-view-switch">
        <button className={`admin-btn ${view === 'articles' ? 'admin-btn-primary' : 'admin-btn-secondary'}`} onClick={() => setView('articles')}>{tr('Articoli')}</button>
        <button className={`admin-btn ${view === 'unmatched' ? 'admin-btn-primary' : 'admin-btn-secondary'}`} onClick={() => setView('unmatched')}>
          {tr('Codici non trovati nei listini')}{summary?.unmatched_codes ? ` (${summary.unmatched_codes})` : ''}
        </button>
        <button className={`admin-btn ${view === 'eliminations' ? 'admin-btn-primary' : 'admin-btn-secondary'}`} onClick={() => setView('eliminations')}>
          {tr('Eliminazioni annuali')}
        </button>
      </div>

      {view === 'articles' && <ArticleList filters={filters} />}
      {view === 'unmatched' && <UnmatchedList filters={filters} onLinked={() => setReloadKey(k => k + 1)} />}
      {view === 'eliminations' && <EliminationsForm companies={companies} defaultCompanyId={companyId} />}
    </div>
  );
};

/* ---------- Yearly eliminations ---------- */

const EliminationsForm: React.FC<{ companies: any[]; defaultCompanyId: string }> = ({ companies, defaultCompanyId }) => {
  const [companyId, setCompanyId] = useState(defaultCompanyId);
  const [codes, setCodes] = useState('');
  const [status, setStatus] = useState('eliminato');
  const [year, setYear] = useState(String(new Date().getFullYear() + 1));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ updated: number; not_found: string[] } | null>(null);
  const [error, setError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [extracted, setExtracted] = useState<any | null>(null);
  const [openSeries, setOpenSeries] = useState<string | null>(null);

  // Reads the PDF / e-mail of the supplier (or the text pasted below) and fills the list of codes
  const readList = async (useText: boolean) => {
    setReading(true); setError(''); setResult(null); setExtracted(null);
    try {
      const r = await apiService.extractArticleEliminations(companyId, useText ? null : file, useText ? codes : '');
      const d = r.data;
      const list: string[] = [];
      for (const c of d.codes || []) list.push(c.article_code || c.code);
      for (const sr of d.series || []) for (const a of sr.articles || []) list.push(a.code);
      setCodes([...new Set(list)].join('\n'));
      if (d.status) setStatus(d.status);
      if (d.year) setYear(String(d.year));
      setExtracted(d);
    } catch (e) { setError(errorText(e)); }
    setReading(false);
  };

  const count = codes.split(/[\n,;\t]+/).map(c => c.trim()).filter(Boolean).length;
  const save = async () => {
    setBusy(true); setError(''); setResult(null);
    try {
      const r = await apiService.bulkArticleLifecycle({ company_id: companyId, codes, status, year: status === 'in_collezione' || !year ? null : Number(year) });
      setResult(r.data);
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };

  return (
    <div className="revenue-card">
      <h3 className="card-section-title">{tr("Registra le eliminazioni dell'anno")}</h3>
      <p className="pl-muted" style={{ marginTop: 0 }}>
        {tr("Incolla i codici articolo (uno per riga, o separati da virgola) della lista eliminazioni dell'azienda. Lo stato compare accanto all'articolo nelle offerte e nelle fatture.")}
      </p>
      <div className="upload-selectors" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <select value={companyId} onChange={e => setCompanyId(e.target.value)}>
          <option value="">{tr('Seleziona Azienda')} *</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={status} onChange={e => setStatus(e.target.value)}>
          {LIFECYCLE_OPTIONS.map(o => <option key={o.value} value={o.value}>{tr(o.label)}</option>)}
        </select>
        {status !== 'in_collezione' && (
          <input type="number" min={1990} max={2100} value={year} onChange={e => setYear(e.target.value)} placeholder={tr('Anno')} style={{ width: 90 }} />
        )}
      </div>
      <div className="elim-read">
        <strong>{tr("Leggi la lista dell'azienda")}</strong>
        <span className="pl-muted">{tr('Carica il PDF o la mail (.eml) che manda l\'azienda: l\'app trova i codici, e se c\'è scritto "serie intera" prende dal listino tutti gli articoli di quella serie. Puoi anche incollare il testo della mail qui sotto e premere "Leggi il testo incollato".')}</span>
        <div className="elim-read-row">
          <input type="file" accept=".pdf,.eml,.txt,application/pdf,message/rfc822,text/plain" onChange={e => setFile(e.target.files?.[0] || null)} />
          <button className="admin-btn admin-btn-primary" disabled={!companyId || !file || reading} onClick={() => readList(false)}>{reading ? tr('Lettura in corso…') : tr('Leggi il file')}</button>
          <button className="admin-btn admin-btn-secondary" disabled={!companyId || !codes.trim() || reading} onClick={() => readList(true)}>{tr('Leggi il testo incollato')}</button>
          {!companyId && <span className="pl-muted">{tr("Scegli prima l'azienda")}</span>}
        </div>
      </div>
      {extracted && (() => {
        const matched = (extracted.codes || []).filter((c: any) => c.article_code);
        const missing = (extracted.codes || []).filter((c: any) => !c.article_code);
        return (
          <div className="pl-message elim-summary">
            <div>{tr('Dalla lista:')} <strong>{matched.length}</strong> {tr('codici trovati nel listino')}{missing.length ? `, ${tr('{n} non trovati', { n: missing.length })}` : ''}{(extracted.series || []).length ? `, ${tr('{n} serie intere', { n: (extracted.series || []).length })}` : ''}. {tr('Controlla qui sotto e premi Aggiorna.')}</div>
            {(extracted.series || []).map((sr: any) => (
              <div key={sr.series} className="elim-series">
                <button className="elim-series-btn" onClick={() => setOpenSeries(o => (o === sr.series ? null : sr.series))}>
                  {openSeries === sr.series ? '▾' : '▸'} {tr('Serie {name}: {n} articoli dal listino', { name: sr.series, n: sr.articles.length })}{sr.detail ? ` (${tr('nota: {text}', { text: sr.detail })})` : ''}
                </button>
                {sr.articles.length === 0 && <span className="client-suggestion-error"> {tr('nessun articolo con questo nome nel listino')}</span>}
                {openSeries === sr.series && <div className="elim-series-list">{sr.articles.map((a: any) => <div key={a.code}><span className="article-code">{a.code}</span> {a.description || ''}</div>)}</div>}
              </div>
            ))}
            {missing.length > 0 && <div>{tr('Non trovati nel listino:')} <span className="article-code">{missing.map((c: any) => c.code).join(', ')}</span></div>}
            {(extracted.codes || []).some((c: any) => c.replaced_by) && (
              <div className="pl-muted">{tr('Sostituzioni indicate:')} {(extracted.codes || []).filter((c: any) => c.replaced_by).map((c: any) => `${c.code} → ${c.replaced_by}`).join(', ')}</div>
            )}
          </div>
        );
      })()}
      <textarea
        value={codes} onChange={e => setCodes(e.target.value)} rows={8}
        placeholder={tr('Es.') + '\n0013288\n0013290\nPIE612GR'}
        style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem', border: '1px solid var(--color-border)', borderRadius: 4, fontFamily: 'monospace', fontSize: '0.8rem' }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
        <button className="admin-btn admin-btn-primary" disabled={busy || !companyId || !count} onClick={save}>
          {busy ? tr('Salvataggio…') : count === 1 ? tr('Aggiorna 1 articolo') : tr('Aggiorna {n} articoli', { n: count || '' })}
        </button>
        {error && <span className="client-suggestion-error">{error}</span>}
      </div>
      {result && (
        <div className={`pl-message ${result.not_found.length ? '' : 'pl-message-ok'}`} style={{ marginTop: 12 }}>
          {tr('Aggiornati {n} articoli.', { n: result.updated })}
          {result.not_found.length > 0 && (
            <> {tr('Non trovati nel listino ({n}):', { n: result.not_found.length })} <span className="article-code">{result.not_found.join(', ')}</span></>
          )}
        </div>
      )}
    </div>
  );
};

/* ---------- Article list with detail ---------- */

const ArticleList: React.FC<{ filters: any }> = ({ filters }) => {
  const [search, setSearch] = useState('');
  const [searchApplied, setSearchApplied] = useState('');
  const [onlySold, setOnlySold] = useState(true);
  const [sort, setSort] = useState('revenue');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // The table can scroll sideways: keep the open detail as wide as the visible area
  const wrapRef = useRef<HTMLDivElement>(null);
  const [visibleWidth, setVisibleWidth] = useState<number | undefined>(undefined);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setVisibleWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  useEffect(() => { const t = setTimeout(() => { setSearchApplied(search); setPage(1); }, 350); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [filters, onlySold, sort]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiService.getArticles({ ...filters, search: searchApplied || undefined, only_sold: onlySold, sort, page, limit: 50 });
      setData(res.data);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [filters, searchApplied, onlySold, sort, page]);
  useEffect(() => { load(); }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="revenue-card">
      <div className="art-toolbar">
        <input className="art-search" value={search} onChange={e => setSearch(e.target.value)} placeholder={tr('Cerca codice o descrizione…')} />
        <label className="pl-checkbox"><input type="checkbox" checked={onlySold} onChange={e => setOnlySold(e.target.checked)} /> {tr('Solo articoli venduti')}</label>
        <select value={sort} onChange={e => setSort(e.target.value)}>
          <option value="revenue">{tr('Ordina per fatturato')}</option>
          <option value="quantity">{tr('Ordina per quantità')}</option>
          <option value="discount">{tr('Ordina per sconto medio')}</option>
          <option value="last">{tr('Ordina per ultima vendita')}</option>
          <option value="price">{tr('Ordina per prezzo di listino')}</option>
          <option value="code">{tr('Ordina per codice')}</option>
        </select>
        <span className="invoice-count art-count">{data ? tr('{n} articoli', { n: fmtNum(data.total) }) : ''}{loading ? ' · ' + tr('caricamento…') : ''}</span>
      </div>

      {data && data.articles.length === 0 ? (
        <div className="revenue-empty">
          <p>{onlySold ? tr('Nessun articolo venduto con questi filtri') : tr('Nessun articolo trovato')}</p>
          {onlySold && <p className="empty-hint">{tr('Togli "Solo articoli venduti" per vedere tutto il listino')}</p>}
        </div>
      ) : data && (
        <div className="pl-table-wrap" ref={wrapRef}>
          <table className="revenue-table art-table">
            <thead>
              <tr>
                <th>{tr('Codice')}</th><th>{tr('Descrizione')}</th><th>{tr('Azienda')}</th><th>{tr('UM')}</th>
                <th className="num">{tr('Listino')}</th><th className="num">{tr('Qtà venduta')}</th><th className="num">{tr('Fatturato')}</th>
                <th className="num">{tr('Prezzo medio netto')}</th><th className="num">{tr('Sconto medio')}</th><th className="num">{tr('Clienti')}</th><th>{tr('Ultima vendita')}</th>
              </tr>
            </thead>
            <tbody>
              {data.articles.map((a: any) => (
                <React.Fragment key={a.id}>
                  <tr className={`invoice-row ${openId === a.id ? 'expanded' : ''}`} onClick={() => setOpenId(openId === a.id ? null : a.id)}>
                    <td className="article-code">{a.code}</td>
                    <td>
                      {a.description || '–'}
                      {a.manual && <span className="art-badge">{tr('fuori listino')}</span>}
                      <LifecycleBadge article={a} />
                    </td>
                    <td>{a.company_name}</td>
                    <td>{a.unit || '–'}</td>
                    <td className="num">{eur(a.list_price, 4)}</td>
                    <td className="num">{a.lines ? qty(a.quantity) : '–'}</td>
                    <td className="num">{a.lines ? eur(a.revenue) : '–'}</td>
                    <td className="num">{eur(a.avg_net_price, 4)}</td>
                    <td className="num">{pct(a.avg_discount)}</td>
                    <td className="num">{a.clients || '–'}</td>
                    <td>{date(a.last_date)}</td>
                  </tr>
                  {openId === a.id && (
                    <tr className="invoice-detail-row">
                      <td colSpan={11} className="art-detail-cell">
                        <div className="art-detail-pin" style={visibleWidth ? { width: visibleWidth - 24 } : undefined}>
                          <ArticleDetail id={a.id} filters={filters} onDeleted={() => { setOpenId(null); load(); }} />
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="art-pager">
          <button className="admin-btn admin-btn-secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>‹ {tr('Precedenti')}</button>
          <span>{tr('Pagina {page} di {pages}', { page, pages })}</span>
          <button className="admin-btn admin-btn-secondary" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>{tr('Successivi')} ›</button>
        </div>
      )}
    </div>
  );
};

/** Price of one purchase with its quantity and date (last / lowest / highest). */
const PricePoint: React.FC<{ p: any; withClient?: boolean }> = ({ p, withClient }) => {
  if (!p) return <span className="pl-muted">–</span>;
  return (
    <span className="art-point">
      <strong>{eur(p.price, 2)}</strong>
      <small>
        {qty(p.quantity)}{p.unit ? ` ${p.unit}` : ''} · {date(p.date)}
      </small>
      <small>
        {withClient && p.client_name ? <>{p.client_name} · </> : null}
        {p.invoice_number ? <>{tr('fatt. {n}', { n: p.invoice_number })}</> : null}
      </small>
    </span>
  );
};

const ArticleDetail: React.FC<{ id: string; filters: any; onDeleted?: () => void }> = ({ id, filters, onDeleted }) => {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [pickSuccessor, setPickSuccessor] = useState(false);

  const load = useCallback(() => {
    apiService.getArticle(id, { client_id: filters.client_id, start_date: filters.start_date, end_date: filters.end_date })
      .then(r => setD(r.data)).catch(e => setError(errorText(e)));
  }, [id, filters]);
  useEffect(() => { load(); }, [load]);

  const unlink = async (code: string) => {
    if (!window.confirm(tr('Scollegare il codice {code} da questo articolo?', { code }))) return;
    try { await apiService.unlinkArticleCode(id, code); load(); } catch (e) { alert(errorText(e)); }
  };

  const setStatus = async (data: { discontinued?: boolean; replaced_by_id?: string | null; lifecycle_status?: string; elimination_year?: number | null; on_request_note?: string | null }) => {
    try { await apiService.updateArticleStatus(id, data); setPickSuccessor(false); load(); } catch (e) { alert(errorText(e)); }
  };
  const remove = async () => {
    if (!window.confirm(tr('Eliminare questo articolo creato a mano? Le sue righe fattura torneranno tra i codici non trovati.'))) return;
    try { await apiService.deleteManualArticle(id); onDeleted?.(); } catch (e) { alert(errorText(e)); }
  };

  if (error) return <div className="invoice-error-msg">{error}</div>;
  if (!d) return <div className="pl-muted">{tr('Caricamento…')}</div>;
  const a = d.article;
  const t = d.totals;

  return (
    <div className="art-detail">
      <div className="art-detail-head">
        <div>
          <div className="art-detail-title"><span className="article-code">{a.code}</span> {a.description}</div>
          <div className="pl-muted">
            {a.company_name} · {a.manual && !a.price_list_id ? <>{tr('articolo fuori listino, creato a mano')}</> : (
              <>{tr('listino attuale:')} <strong>{eur(a.list_price, 4)}</strong>{a.unit ? ` / ${a.unit}` : ''}{a.price_list_name ? ` (${a.price_list_name})` : ''}</>
            )}
          </div>
          <div className="art-status">
            <select value={a.lifecycle_status || (a.discontinued ? 'eliminato' : 'in_collezione')} onChange={e => setStatus({ lifecycle_status: e.target.value })} title={tr('Stato nella collezione')}>
              {LIFECYCLE_OPTIONS.map(o => <option key={o.value} value={o.value}>{tr(o.label)}</option>)}
            </select>
            {(a.lifecycle_status && a.lifecycle_status !== 'in_collezione') && (
              <input
                type="number" min={1990} max={2100} placeholder={tr('Anno')} style={{ width: 80 }}
                defaultValue={a.elimination_year || ''} key={`y-${a.elimination_year}`}
                onBlur={e => { const v = e.target.value; if (String(v) !== String(a.elimination_year || '')) setStatus({ elimination_year: v ? Number(v) : null }); }}
                title={tr('Anno di eliminazione')}
              />
            )}
            {d.replaced_by ? (
              <span>{tr('Sostituito da')} <span className="article-code">{d.replaced_by.code}</span> {d.replaced_by.description}
                <button className="btn-icon" title={tr('Togli')} onClick={() => setStatus({ replaced_by_id: null })}>×</button></span>
            ) : (
              <button className="suggestion-btn" onClick={() => setPickSuccessor(!pickSuccessor)}>{tr("Indica l'articolo che lo sostituisce")}</button>
            )}
            {a.manual && <button className="suggestion-btn" onClick={remove}>{tr('Elimina articolo')}</button>}
          </div>
          {pickSuccessor && !d.replaced_by && (
            <div className="art-link">
              <ArticleSearch companyId={a.company_id} excludeId={a.id} actionLabel={tr('Scegli')} onPick={x => setStatus({ replaced_by_id: x.id })} />
            </div>
          )}
          {a.lifecycle_status && a.lifecycle_status !== 'in_collezione' && (
            <div className="art-extra" style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 640 }}>
              <span>{tr('Produzione su richiesta (esito della verifica, quantità minima, tempi):')}</span>
              <textarea
                rows={2} key={`n-${a.updated_at}`} defaultValue={a.on_request_note || ''}
                placeholder={tr("Es. verificato con l'azienda il 10/01: minimo 300 m², 8 settimane")}
                onBlur={e => { if ((e.target.value || '') !== (a.on_request_note || '')) setStatus({ on_request_note: e.target.value }); }}
                style={{ padding: '0.4rem', border: '1px solid var(--color-border)', borderRadius: 4, fontFamily: 'inherit', fontSize: '0.8rem' }}
              />
            </div>
          )}
          {d.replaces.length > 0 && (
            <div className="art-extra">
              {tr('Sostituisce:')}{' '}
              {d.replaces.map((r: any) => <span key={r.id}><span className="article-code">{r.code}</span> {r.description}</span>)}
            </div>
          )}
          {a.extra && Object.keys(a.extra).length > 0 && (
            <div className="art-extra">{Object.entries(a.extra).map(([k, v]) => <span key={k}><em>{k}</em> {String(v)}</span>)}</div>
          )}
          {d.aliases.length > 0 && (
            <div className="art-extra">
              {tr('Codici in fattura collegati a mano:')}{' '}
              {d.aliases.map((c: string) => (
                <span key={c} className="art-alias">{c} <button className="btn-icon" title={tr('Scollega il codice')} onClick={() => unlink(c)}>×</button></span>
              ))}
            </div>
          )}
        </div>
        <div className="art-detail-kpis">
          <div><strong>{qty(t.quantity)}</strong><span>{tr('quantità')}</span></div>
          <div><strong>{eur(t.revenue)}</strong><span>{tr('fatturato')}</span></div>
          <div><strong>{eur(t.avg_net_price, 4)}</strong><span>{tr('prezzo medio netto')}</span></div>
          <div><strong>{eur(t.min_net_price, 4)} – {eur(t.max_net_price, 4)}</strong><span>{tr('prezzo min – max')}</span></div>
          <div><strong>{pct(t.avg_discount)}</strong><span>{tr('sconto medio')}</span></div>
          <div><strong>{t.invoices || 0}</strong><span>{tr('fatture')}</span></div>
        </div>
      </div>

      {t.lines > 0 && (
        <div>
          <h4>{tr('Prezzi di vendita')}</h4>
          <div className="art-price-cards">
            <div><span>{tr('Ultimo')}</span><PricePoint p={t.prices?.last} withClient /></div>
            <div><span>{tr('Minimo')}</span><PricePoint p={t.prices?.min} withClient /></div>
            <div><span>{tr('Massimo')}</span><PricePoint p={t.prices?.max} withClient /></div>
            <div><span>{tr('Medio')}</span><span className="art-point"><strong>{eur(t.avg_net_price, 2)}</strong><small>{tr('su {qty} venduti · {n} clienti', { qty: qty(t.quantity), n: t.clients || 0 })}</small></span></div>
          </div>
        </div>
      )}

      {d.by_client.length > 0 && (
        <div>
          <h4>{tr("Clienti che l'hanno comprato ({n})", { n: d.by_client.length })}</h4>
          <div className="pl-table-wrap">
            <table className="line-items-table art-clients-table">
              <thead>
                <tr>
                  <th>{tr('Cliente')}</th><th className="num">{tr('Fatture')}</th><th className="num">{tr('Qtà')}</th><th className="num">{tr('Fatturato')}</th>
                  <th className="num">{tr('Ultimo prezzo')}</th><th className="num">{tr('Minimo')}</th><th className="num">{tr('Massimo')}</th>
                  <th className="num">{tr('Medio')}</th><th className="num">{tr('Sconto medio')}</th>
                </tr>
              </thead>
              <tbody>
                {d.by_client.map((c: any, i: number) => (
                  <tr key={c.client_key || i}>
                    <td>{c.client_name}{c.country ? <span className="pl-muted"> · {c.country}</span> : null}</td>
                    <td className="num">{c.invoices}</td>
                    <td className="num">{qty(c.quantity)}</td>
                    <td className="num">{eur(c.revenue)}</td>
                    <td className="num"><PricePoint p={c.prices?.last} /></td>
                    <td className="num"><PricePoint p={c.prices?.min} /></td>
                    <td className="num"><PricePoint p={c.prices?.max} /></td>
                    <td className="num"><strong>{eur(c.avg_net_price, 2)}</strong></td>
                    <td className="num">{pct(c.avg_discount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="art-detail-grid">
        <div>
          <h4>{tr('Storico prezzi di listino')}</h4>
          <table className="line-items-table">
            <thead><tr><th>{tr('Listino')}</th><th>{tr('Valido dal')}</th><th className="num">{tr('Prezzo')}</th></tr></thead>
            <tbody>
              {d.prices.map((p: any) => (
                <tr key={p.price_list_id}><td>{p.name}</td><td>{date(p.valid_from || p.created_at)}</td><td className="num">{eur(p.price, 4)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h4>{tr('Per mese')}</h4>
          {d.by_month.length === 0 ? <p className="no-items">{tr('Nessuna vendita')}</p> : (
            <table className="line-items-table">
              <thead><tr><th>{tr('Mese')}</th><th className="num">{tr('Qtà')}</th><th className="num">{tr('Fatturato')}</th><th className="num">{tr('Prezzo medio')}</th></tr></thead>
              <tbody>
                {d.by_month.map((m: any) => (
                  <tr key={m.month}><td>{m.month}</td><td className="num">{qty(m.quantity)}</td><td className="num">{eur(m.revenue)}</td><td className="num">{eur(m.avg_net_price, 4)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {d.lines.length > 0 && (
        <>
          <h4>{tr('Righe fattura')}</h4>
          <div className="pl-table-wrap">
            <table className="line-items-table">
              <thead>
                <tr><th>{tr('Data')}</th><th>{tr('Fattura')}</th><th>{tr('Cliente')}</th><th>{tr('Codice in fattura')}</th><th className="num">{tr('Qtà')}</th><th>{tr('UM')}</th><th className="num">{tr('Prezzo netto')}</th><th className="num">{tr('Listino')}</th><th className="num">{tr('Sconto')}</th><th className="num">{tr('Totale')}</th></tr>
              </thead>
              <tbody>
                {d.lines.map((l: any) => (
                  <tr key={l.id}>
                    <td>{date(l.invoice_date)}</td><td>{l.invoice_number || '–'}</td><td>{l.client_name || '–'}</td>
                    <td className="article-code">{l.article_code}{l.match_status === 'alias' ? ' ↔' : ''}</td>
                    <td className="num">{qty(l.quantity)}</td><td>{l.unit}</td>
                    <td className="num">{eur(l.net_price, 4)}</td><td className="num">{eur(l.list_price, 4)}</td>
                    <td className="num">{l.list_price && l.net_price !== null ? pct(1 - l.net_price / l.list_price) : '–'}</td>
                    <td className="num">{eur(l.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

/* ---------- Codes on invoices that are not in the price lists ---------- */

const UnmatchedList: React.FC<{ filters: any; onLinked: () => void }> = ({ filters, onLinked }) => {
  const [rows, setRows] = useState<any[] | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [mode, setMode] = useState<'link' | 'create'>('link');
  // On a phone the table scrolls sideways: bring the form that opens under the row into view
  const toLeft = (e: React.MouseEvent) => {
    const el = e.currentTarget as HTMLElement;
    const wrap = [el.closest('table'), el.closest('.pl-table-wrap')];
    setTimeout(() => wrap.forEach(w => w?.scrollTo({ left: 0, behavior: 'smooth' })), 0);
  };
  const [rematching, setRematching] = useState(false);

  const load = useCallback(async () => {
    try { const r = await apiService.getUnmatchedArticleCodes(filters); setRows(r.data || []); } catch (e) { console.error(e); }
  }, [filters]);
  useEffect(() => { load(); }, [load]);

  const rematch = async () => {
    if (!filters.company_id) return;
    setRematching(true);
    try { await apiService.rematchArticles(filters.company_id); await load(); onLinked(); } catch (e) { alert(errorText(e)); }
    setRematching(false);
  };

  return (
    <div className="revenue-card">
      <p className="pl-hint">
        {tr("Codici scritti sulle fatture che non corrispondono a nessun articolo dei listini caricati. Se è lo stesso articolo scritto in modo diverso, collegalo all'articolo giusto. Se è un articolo che nel listino non c'è (per esempio una versione vecchia fuori produzione), crealo come articolo fuori listino: avrà le sue statistiche. In entrambi i casi anche le prossime fatture con quel codice verranno abbinate da sole.")}
      </p>
      {filters.company_id && (
        <button className="admin-btn admin-btn-secondary art-rematch" onClick={rematch} disabled={rematching}>
          {rematching ? tr('Controllo in corso…') : tr('Ricontrolla tutte le righe di questa azienda')}
        </button>
      )}
      {!rows ? <div className="revenue-empty">{tr('Caricamento…')}</div> : rows.length === 0 ? (
        <div className="revenue-empty"><p>{tr('Nessun codice da sistemare')}</p></div>
      ) : (
        <div className="pl-table-wrap">
          <table className="revenue-table">
            <thead>
              <tr><th>{tr('Azienda')}</th><th>{tr('Codice in fattura')}</th><th>{tr('Descrizione in fattura')}</th><th className="num">{tr('Righe')}</th><th className="num">{tr('Qtà')}</th><th className="num">{tr('Fatturato')}</th><th>{tr('Ultima')}</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const key = `${r.company_id}:${r.normalized_code}`;
                return (
                  <React.Fragment key={key}>
                    <tr>
                      <td>{r.company_name}</td>
                      <td className="article-code">{r.code}</td>
                      <td>{r.description || '–'}</td>
                      <td className="num">{r.lines}</td>
                      <td className="num">{qty(r.quantity)} {r.unit || ''}</td>
                      <td className="num">{eur(r.revenue)}</td>
                      <td>{date(r.last_date)}</td>
                      <td className="art-actions">
                        <button className="suggestion-btn" onClick={e => { toLeft(e); setMode('link'); setLinking(linking === key && mode === 'link' ? null : key); }}>{tr('Collega a un articolo')}</button>
                        <button className="suggestion-btn" onClick={e => { toLeft(e); setMode('create'); setLinking(linking === key && mode === 'create' ? null : key); }}>{tr('Crea articolo fuori listino')}</button>
                      </td>
                    </tr>
                    {linking === key && (
                      <tr className="invoice-detail-row">
                        <td colSpan={8}>
                          {mode === 'link'
                            ? <LinkPicker row={r} onDone={async () => { setLinking(null); await load(); onLinked(); }} />
                            : <ManualArticleForm row={r} onDone={async () => { setLinking(null); await load(); onLinked(); }} />}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

/** Search box over the articles of one supplier, with one action button per result. */
const ArticleSearch: React.FC<{
  companyId: string; initial?: string; actionLabel: string; excludeId?: string;
  disabled?: boolean; onPick: (a: any) => void;
}> = ({ companyId, initial, actionLabel, excludeId, disabled, onPick }) => {
  // Two separate fields: the code is searched only in the codes, the
  // description only in the descriptions; when both are filled both must match
  const [code, setCode] = useState(initial || '');
  const [desc, setDesc] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const filled = !!(code.trim() || desc.trim());

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!code.trim() && !desc.trim()) { setResults([]); return; }
      try {
        const r = await apiService.getArticles({
          company_id: companyId, code: code.trim() || undefined, description: desc.trim() || undefined,
          only_sold: false, sort: 'code', limit: 25,
        });
        setResults((r.data?.articles || []).filter((a: any) => a.id !== excludeId));
      } catch (e) { console.error(e); }
    }, 300);
    return () => clearTimeout(t);
  }, [code, desc, companyId, excludeId]);

  return (
    <>
      <div className="art-search-fields">
        <label className="art-field">{tr('Codice')}
          <input className="art-search" value={code} onChange={e => setCode(e.target.value)} placeholder={tr('es. nd603')} />
        </label>
        <label className="art-field">{tr('Descrizione')}
          <input className="art-search" value={desc} onChange={e => setDesc(e.target.value)} placeholder={tr('es. deviatore satinato')} />
        </label>
      </div>
      {filled && (results.length === 0 ? <p className="no-items">{tr('Nessun articolo trovato.')}</p> : (
        <ul className="art-link-results">
          {results.map(a => (
            <li key={a.id}>
              <span className="article-code">{a.code}</span> {a.description} <span className="pl-muted">{eur(a.list_price, 4)}</span>
              {a.discontinued && <span className="art-badge">{tr('fuori produzione')}</span>}
              <button className="suggestion-btn suggestion-btn-primary" disabled={disabled} onClick={() => onPick(a)}>{actionLabel}</button>
            </li>
          ))}
        </ul>
      ))}
    </>
  );
};

const LinkPicker: React.FC<{ row: any; onDone: () => void }> = ({ row, onDone }) => {
  const [saving, setSaving] = useState(false);
  const link = async (articleId: string) => {
    setSaving(true);
    try {
      await apiService.linkArticleCode({ company_id: row.company_id, code: row.code, article_id: articleId });
      onDone();
    } catch (e) { alert(errorText(e)); }
    setSaving(false);
  };
  return (
    <div className="art-link">
      <div>{tr('Cerca nel listino di')} <strong>{row.company_name}</strong> {tr("l'articolo a cui corrisponde il codice")} <span className="article-code">{row.code}</span>:</div>
      <ArticleSearch companyId={row.company_id} initial={String(row.code || '').replace(/^[._\s]+/, '')} actionLabel={tr('Collega')} disabled={saving} onPick={a => link(a.id)} />
    </div>
  );
};

/** Creates an article that is not in the price lists from a code found on invoices. */
const ManualArticleForm: React.FC<{ row: any; onDone: () => void }> = ({ row, onDone }) => {
  const [description, setDescription] = useState(row.description || '');
  const [discontinued, setDiscontinued] = useState(true);
  const [successor, setSuccessor] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await apiService.createManualArticle({
        company_id: row.company_id, code: row.code, description, unit: row.unit || null,
        discontinued, replaced_by_id: successor?.id || null,
      });
      onDone();
    } catch (e) { alert(errorText(e)); }
    setSaving(false);
  };

  return (
    <div className="art-link">
      <div>
        {tr("Crea l'articolo")} <span className="article-code">{row.code}</span> {tr('per')} <strong>{row.company_name}</strong> {tr('anche se non è nei listini. Le righe con questo codice, anche delle prossime fatture, verranno contate su questo articolo, con le sue statistiche.')}
      </div>
      <label className="art-field">{tr('Descrizione')}
        <input className="art-search" value={description} onChange={e => setDescription(e.target.value)} />
      </label>
      <label className="pl-checkbox"><input type="checkbox" checked={discontinued} onChange={e => setDiscontinued(e.target.checked)} /> {tr('Fuori produzione')}</label>
      <div className="art-field">
        {tr('Sostituito da (facoltativo)')}
        {successor ? (
          <div className="art-successor">
            <span className="article-code">{successor.code}</span> {successor.description}
            <button className="btn-icon" title={tr('Togli')} onClick={() => setSuccessor(null)}>×</button>
          </div>
        ) : (
          <ArticleSearch companyId={row.company_id} actionLabel={tr('Scegli')} onPick={setSuccessor} />
        )}
      </div>
      <div>
        <button className="admin-btn admin-btn-primary" disabled={saving || !description.trim()} onClick={save}>
          {saving ? tr('Creazione…') : tr('Crea articolo')}
        </button>
      </div>
    </div>
  );
};

export default ArticlesTab;
