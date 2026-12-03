import React, { useState, useEffect, useCallback } from 'react';
import { apiService } from '../services/api';
import { itNumberFormat } from '../utils/numberFormat';
import { tr } from '../i18n';

/**
 * Commission scales ("scale provvigionali"): commission % by product family and discount tier
 * for a company. When a company has an active scale, its invoices' commission is computed
 * line by line from it. The second panel shows the company's articles with their family
 * (recognised from code/description, or chosen by hand).
 */

type Tier = { discount: string };
type Category = {
  id: string; name: string; keywords: string[]; rates: (number | null)[];
  net_price?: boolean; net_rate?: number | null; is_default?: boolean;
};
type CountryRule = { country: string; extra_points: number; excluded_clients: string[] };
type Note = { title: string; text: string };
type Schedule = {
  title: string; subtitle: string; active: boolean; tiers: Tier[]; categories: Category[];
  over_step: number; over_minus: number; country_rules: CountryRule[]; notes: Note[];
};

const formatCurrency = (amount: number) =>
  itNumberFormat({ style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(amount) || 0);

const newId = () => `cat-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

const emptySchedule = (): Schedule => ({
  title: tr('Scala provvigionale'), subtitle: '', active: true,
  tiers: [{ discount: '' }],
  categories: [{ id: 'altri', name: tr('Altri prodotti'), keywords: [], rates: [null], is_default: true }],
  over_step: 5, over_minus: 1, country_rules: [], notes: [],
});

const fromApi = (d: any): Schedule => ({
  title: d.title || '', subtitle: d.subtitle || '', active: d.active !== false,
  tiers: d.tiers || [], categories: d.categories || [],
  over_step: Number(d.over_step) || 0, over_minus: Number(d.over_minus) || 0,
  country_rules: d.country_rules || [], notes: d.notes || [],
});

export const CommissionSchedules: React.FC = () => {
  const [companies, setCompanies] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [exists, setExists] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [openKeywords, setOpenKeywords] = useState<string | null>(null);

  // Articles panel
  const [articles, setArticles] = useState<any[]>([]);
  const [articlesTotal, setArticlesTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [onlySold, setOnlySold] = useState(true);
  const [catFilter, setCatFilter] = useState('');
  const [page, setPage] = useState(1);
  const PAGE = 100;

  useEffect(() => {
    (async () => {
      try {
        const [compRes, schRes] = await Promise.all([apiService.getCompanies(), apiService.getCommissionSchedules()]);
        const comps = (compRes.data || []).slice().sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
        setCompanies(comps);
        setSchedules(schRes.data || []);
        const first = (schRes.data || [])[0]?.company_id;
        if (first) setCompanyId(first);
      } catch (err) {
        console.error('Errore caricamento scale provvigionali:', err);
      }
    })();
  }, []);

  const loadSchedule = useCallback(async (cid: string) => {
    setMessage('');
    setDirty(false);
    if (!cid) { setSchedule(null); setExists(false); return; }
    try {
      const res = await apiService.getCommissionSchedule(cid);
      if (res.data) { setSchedule(fromApi(res.data)); setExists(true); }
      else { setSchedule(null); setExists(false); }
    } catch (err) {
      console.error('Errore caricamento scala:', err);
    }
  }, []);

  useEffect(() => { loadSchedule(companyId); setPage(1); setCatFilter(''); }, [companyId, loadSchedule]);

  const loadArticles = useCallback(async () => {
    if (!companyId || !exists) { setArticles([]); setArticlesTotal(0); setCounts({}); return; }
    try {
      const res = await apiService.getCommissionScheduleArticles(companyId, {
        search: search.trim() || undefined, only_sold: onlySold, category: catFilter || undefined, page, limit: PAGE,
      });
      setArticles(res.data?.rows || []);
      setArticlesTotal(res.data?.total || 0);
      setCounts(res.data?.counts || {});
    } catch (err) {
      console.error('Errore caricamento articoli:', err);
    }
  }, [companyId, exists, search, onlySold, catFilter, page]);

  useEffect(() => {
    const t = setTimeout(loadArticles, 300);
    return () => clearTimeout(t);
  }, [loadArticles]);

  // ─── Editing helpers ─────────────────────────────────
  const update = (fn: (s: Schedule) => Schedule) => {
    setSchedule(prev => (prev ? fn(prev) : prev));
    setDirty(true);
    setMessage('');
  };
  const setCat = (i: number, patch: Partial<Category>) =>
    update(s => ({ ...s, categories: s.categories.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const moveCat = (i: number, dir: -1 | 1) => update(s => {
    const cats = [...s.categories];
    const j = i + dir;
    if (j < 0 || j >= cats.length) return s;
    [cats[i], cats[j]] = [cats[j], cats[i]];
    return { ...s, categories: cats };
  });

  const handleSave = async () => {
    if (!schedule || !companyId) return;
    setSaving(true);
    try {
      const payload = {
        ...schedule,
        categories: schedule.categories.map(c => ({
          ...c,
          keywords: (c.keywords || []).map(k => k.trim()).filter(Boolean),
          rates: schedule.tiers.map((_, i) => c.rates?.[i] ?? null),
        })),
        country_rules: schedule.country_rules
          .filter(r => r.country.trim())
          .map(r => ({ ...r, excluded_clients: (r.excluded_clients || []).map(x => x.trim()).filter(Boolean) })),
        notes: schedule.notes.filter(n => n.title.trim() || n.text.trim()),
      };
      const res = await apiService.saveCommissionSchedule(companyId, payload);
      setSchedule(fromApi(res.data));
      setExists(true);
      setDirty(false);
      const schRes = await apiService.getCommissionSchedules();
      setSchedules(schRes.data || []);
      setMessage(tr('Scala salvata. Per applicarla alle fatture già caricate usa "Ricalcola fatture".'));
      loadArticles();
    } catch (err) {
      console.error('Errore salvataggio scala:', err);
      setMessage(tr('Errore durante il salvataggio.'));
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!companyId || !window.confirm(tr('Eliminare la scala provvigionale di questa azienda? Le fatture torneranno alla percentuale unica.'))) return;
    try {
      await apiService.deleteCommissionSchedule(companyId);
      const schRes = await apiService.getCommissionSchedules();
      setSchedules(schRes.data || []);
      loadSchedule(companyId);
    } catch (err) {
      console.error('Errore eliminazione scala:', err);
    }
  };

  const handleRecalculate = async () => {
    if (!companyId || !window.confirm(tr('Ricalcolare le provvigioni delle fatture di questa azienda? Quelle già fatturate o pagate e quelle modificate a mano non cambiano.'))) return;
    try {
      const res = await apiService.recalculateCompanyCommissions(companyId);
      setMessage(tr('{n} fatture ricalcolate.', { n: res.data?.recalculated ?? 0 }));
    } catch (err) {
      console.error('Errore ricalcolo:', err);
      setMessage(tr('Errore durante il ricalcolo.'));
    }
  };

  const handleArticleCategory = async (articleId: string, categoryId: string) => {
    try {
      await apiService.setArticleCommissionCategory(articleId, categoryId || null);
      loadArticles();
    } catch (err) {
      console.error('Errore cambio famiglia:', err);
    }
  };

  const catName = (id: string | null) => schedule?.categories.find(c => c.id === id)?.name || '-';
  const hasSchedule = (cid: string) => schedules.some(s => s.company_id === cid);

  return (
    <div className="admin-tab-content adm-own cs-page">
      <div className="adm-toolbar">
        <label className="cs-field cs-company">
          <span>{tr('Azienda')}</span>
          <select value={companyId} onChange={e => setCompanyId(e.target.value)}>
            <option value="">{tr('Seleziona...')}</option>
            {companies.map(c => (
              <option key={c.id} value={c.id}>{c.name}{hasSchedule(c.id) ? ` • ${tr('scala')}` : ''}</option>
            ))}
          </select>
        </label>
        {companyId && exists && (
          <div className="adm-icons">
            <button className="pd-btn" onClick={handleRecalculate}>{tr('Ricalcola fatture')}</button>
            <button className="pd-btn" onClick={handleDelete}>{tr('Elimina scala')}</button>
          </div>
        )}
      </div>

      {!companyId && <div className="adm-empty">{tr('Scegli un\'azienda per vedere o creare la sua scala provvigionale.')}</div>}

      {companyId && !schedule && (
        <div className="adm-empty">
          <p style={{ marginTop: 0 }}>{tr('Questa azienda non ha una scala provvigionale: le provvigioni usano la percentuale unica della scheda Aziende.')}</p>
          <button className="pd-btn pd-btn-primary" onClick={() => { setSchedule(emptySchedule()); setDirty(true); }}>
            {tr('+ Crea scala provvigionale')}
          </button>
        </div>
      )}

      {companyId && schedule && (
        <>
          {/* ─── Scale ─── */}
          <div className="pd-panel" style={{ ['--pd-accent' as any]: 'var(--pantone-tibetan-red, #6F303A)' }}>
            <div className="pd-panel-head">
              <h2 style={{ margin: 0 }}>{tr('Scala provvigionale')}</h2>
              <div className="adm-icons">
                <label className="cs-check">
                  <input type="checkbox" checked={schedule.active} onChange={e => update(s => ({ ...s, active: e.target.checked }))} />
                  {tr('Usa per calcolare le provvigioni')}
                </label>
                <button className="pd-btn pd-btn-primary" onClick={handleSave} disabled={saving || !dirty}>
                  {saving ? tr('Salvataggio...') : tr('Salva')}
                </button>
              </div>
            </div>
            {message && <p className="cs-message">{message}</p>}

            <div className="cs-grid2">
              <label className="cs-field">
                <span>{tr('Titolo')}</span>
                <input value={schedule.title} onChange={e => update(s => ({ ...s, title: e.target.value }))} />
              </label>
              <label className="cs-field">
                <span>{tr('Sottotitolo')}</span>
                <input value={schedule.subtitle} onChange={e => update(s => ({ ...s, subtitle: e.target.value }))} />
              </label>
            </div>

            <div className="adm-tablewrap">
              <table className="cs-table">
                <thead>
                  <tr>
                    <th>{tr('Categoria / famiglia')}</th>
                    {schedule.tiers.map((t, i) => (
                      <th key={i}>
                        <div className="cs-tier-head">
                          <span>{tr('Sconto max {n}', { n: i + 1 })}</span>
                          <span className="cs-inline cs-tight">
                            <input
                              className="cs-input-sm"
                              value={t.discount}
                              placeholder="45+10"
                              onChange={e => update(s => ({ ...s, tiers: s.tiers.map((x, j) => (j === i ? { discount: e.target.value } : x)) }))}
                            />
                            {schedule.tiers.length > 1 && (
                              <button className="cs-link" title={tr('Togli fascia')} onClick={() => update(s => ({
                                ...s,
                                tiers: s.tiers.filter((_, j) => j !== i),
                                categories: s.categories.map(c => ({ ...c, rates: (c.rates || []).filter((_, j) => j !== i) })),
                              }))}>×</button>
                            )}
                          </span>
                        </div>
                      </th>
                    ))}
                    <th>{tr('Prezzo netto')}</th>
                    <th>{tr('Riconoscimento')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {schedule.categories.map((c, i) => (
                    <React.Fragment key={c.id}>
                      <tr>
                        <td className="cs-name">
                          <textarea rows={Math.min(4, Math.max(1, Math.ceil((c.name || '').length / 34)))} value={c.name} onChange={e => setCat(i, { name: e.target.value })} />
                          {c.is_default && <span className="pd-chip pd-chip-soft cs-chip">{tr('per tutto il resto')}</span>}
                        </td>
                        {schedule.tiers.map((_, ti) => (
                          <td key={ti}>
                            <span className="cs-inline cs-tight">
                              <input
                                className="cs-input-sm"
                                type="number" step="0.1" min="0" max="100"
                                disabled={!!c.net_price}
                                value={c.net_price ? '' : (c.rates?.[ti] ?? '')}
                                onChange={e => {
                                  const rates = schedule.tiers.map((__, k) => c.rates?.[k] ?? null);
                                  rates[ti] = numOrNull(e.target.value);
                                  setCat(i, { rates });
                                }}
                              />
                              {!c.net_price && <span className="cs-muted">%</span>}
                            </span>
                          </td>
                        ))}
                        <td>
                          <span className="cs-inline cs-tight">
                            <input type="checkbox" checked={!!c.net_price} onChange={e => setCat(i, { net_price: e.target.checked })} />
                            {c.net_price && (
                              <>
                                <input className="cs-input-sm" type="number" step="0.1" min="0" max="100" value={c.net_rate ?? ''} onChange={e => setCat(i, { net_rate: numOrNull(e.target.value) })} />
                                <span className="cs-muted">%</span>
                              </>
                            )}
                          </span>
                        </td>
                        <td>
                          {c.is_default ? (
                            <span className="cs-muted">{tr('articoli non riconosciuti')}</span>
                          ) : (
                            <button className="cs-link" onClick={() => setOpenKeywords(openKeywords === c.id ? null : c.id)}>
                              {tr('{n} parole chiave', { n: (c.keywords || []).filter(k => k.trim()).length })}
                            </button>
                          )}
                        </td>
                        <td>
                          <div className="adm-icons">
                            <button className="admin-btn-icon" title={tr('Sposta su')} onClick={() => moveCat(i, -1)}>↑</button>
                            <button className="admin-btn-icon" title={tr('Sposta giù')} onClick={() => moveCat(i, 1)}>↓</button>
                            {!c.is_default && (
                              <button className="admin-btn-icon danger" title={tr('Elimina')} onClick={() => update(s => ({ ...s, categories: s.categories.filter((_, j) => j !== i) }))}>×</button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {openKeywords === c.id && !c.is_default && (
                        <tr className="cs-kw-row">
                          <td colSpan={schedule.tiers.length + 4}>
                            <textarea
                              rows={Math.min(14, Math.max(4, (c.keywords || []).length + 1))}
                              value={(c.keywords || []).join('\n')}
                              onChange={e => setCat(i, { keywords: e.target.value.split('\n') })}
                            />
                            <p className="cs-muted">
                              {tr('Una regola per riga, cercata nel codice e nella descrizione dell\'articolo. Le parole di una riga devono esserci tutte; con | si indicano alternative (VASCA PIETRA|MARMO); con * una parola che inizia così (PROFUM*); con code: l\'inizio del codice articolo (code:MR147). Vale la prima famiglia, dall\'alto, che riconosce l\'articolo.')}
                            </p>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="cs-inline">
            <button className="pd-btn pd-btn-sm" onClick={() => update(s => ({ ...s, tiers: [...s.tiers, { discount: '' }] }))}>
              {tr('+ Fascia')}
            </button>
            <button
              className="pd-btn pd-btn-sm"
              onClick={() => {
                const cat: Category = { id: newId(), name: tr('Nuova famiglia'), keywords: [], rates: schedule.tiers.map(() => null) };
                update(s => {
                  const cats = [...s.categories];
                  const at = cats.findIndex(c => c.is_default);
                  cats.splice(at < 0 ? cats.length : at, 0, cat);
                  return { ...s, categories: cats };
                });
                setOpenKeywords(cat.id);
              }}
            >
              {tr('+ Famiglia')}
            </button>
            </div>

            <div className="cs-section">
              <h3>{tr('Oltre l\'ultima fascia')}</h3>
              <div className="cs-inline">
                {tr('ogni')}
                <input className="cs-input-sm" type="number" step="0.5" min="0" value={schedule.over_step} onChange={e => update(s => ({ ...s, over_step: Number(e.target.value) || 0 }))} />
                {tr('% di sconto in più toglie')}
                <input className="cs-input-sm" type="number" step="0.5" min="0" value={schedule.over_minus} onChange={e => update(s => ({ ...s, over_minus: Number(e.target.value) || 0 }))} />
                {tr('punti di provvigione')}
              </div>
            </div>

            <div className="cs-section">
              <h3>{tr('Extra per paese')}</h3>
              {schedule.country_rules.map((r, i) => (
                <div key={i} className="cs-inline">
                  <input placeholder={tr('Paese')} value={r.country} onChange={e => update(s => ({ ...s, country_rules: s.country_rules.map((x, j) => (j === i ? { ...x, country: e.target.value } : x)) }))} />
                  <span>+</span>
                  <input className="cs-input-sm" type="number" step="0.1" value={r.extra_points} onChange={e => update(s => ({ ...s, country_rules: s.country_rules.map((x, j) => (j === i ? { ...x, extra_points: Number(e.target.value) || 0 } : x)) }))} />
                  <span>{tr('punti, escluso:')}</span>
                  <input
                    className="cs-grow"
                    placeholder={tr('clienti esclusi, separati da virgola')}
                    value={(r.excluded_clients || []).join(',')}
                    onChange={e => update(s => ({ ...s, country_rules: s.country_rules.map((x, j) => (j === i ? { ...x, excluded_clients: e.target.value.split(',') } : x)) }))}
                  />
                  <button className="admin-btn-icon danger" title={tr('Elimina')} onClick={() => update(s => ({ ...s, country_rules: s.country_rules.filter((_, j) => j !== i) }))}>×</button>
                </div>
              ))}
              <button className="pd-btn pd-btn-sm" onClick={() => update(s => ({ ...s, country_rules: [...s.country_rules, { country: '', extra_points: 0, excluded_clients: [] }] }))}>
                {tr('+ Paese')}
              </button>
            </div>

            <div className="cs-section">
              <h3>{tr('Note (mediazioni, accordi)')}</h3>
              {schedule.notes.map((n, i) => (
                <div key={i} className="cs-note">
                  <input placeholder={tr('Titolo')} value={n.title} onChange={e => update(s => ({ ...s, notes: s.notes.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }))} />
                  <textarea rows={2} value={n.text} onChange={e => update(s => ({ ...s, notes: s.notes.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) }))} />
                  <button className="admin-btn-icon danger" title={tr('Elimina')} onClick={() => update(s => ({ ...s, notes: s.notes.filter((_, j) => j !== i) }))}>×</button>
                </div>
              ))}
              <button className="pd-btn pd-btn-sm" onClick={() => update(s => ({ ...s, notes: [...s.notes, { title: '', text: '' }] }))}>
                {tr('+ Nota')}
              </button>
            </div>
          </div>

          {/* ─── Articles ─── */}
          {exists && (
            <div className="pd-panel" style={{ ['--pd-accent' as any]: 'var(--pantone-sudan-brown)' }}>
              <div className="pd-panel-head">
                <h2 style={{ margin: 0 }}>{tr('Famiglia di ogni articolo')}</h2>
                <span className="adm-count">{tr('{n} articoli', { n: articlesTotal })}</span>
              </div>
              <p className="cs-muted" style={{ marginTop: 0 }}>
                {tr('La famiglia viene riconosciuta da codice e descrizione. Se è sbagliata, sceglila a mano: vale per tutte le fatture ricalcolate da qui in poi.')}
              </p>
              <div className="adm-filterbar">
                <input type="text" placeholder={tr('Cerca codice o descrizione...')} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
                <select value={catFilter} onChange={e => { setCatFilter(e.target.value); setPage(1); }}>
                  <option value="">{tr('Tutte le famiglie')}</option>
                  {schedule.categories.map(c => (
                    <option key={c.id} value={c.id}>{c.name}{counts[c.id] ? ` (${counts[c.id]})` : ''}</option>
                  ))}
                  <option value="_manual">{tr('Scelte a mano')}</option>
                </select>
                <label>
                  <input type="checkbox" checked={onlySold} onChange={e => { setOnlySold(e.target.checked); setPage(1); }} />
                  {tr('Solo articoli venduti')}
                </label>
              </div>
              {dirty && <p className="cs-message">{tr('Salva la scala per aggiornare le famiglie riconosciute.')}</p>}
              <div className="adm-tablewrap">
                <table className="adm-rows">
                  <thead>
                    <tr>
                      <th>{tr('CODICE')}</th>
                      <th>{tr('DESCRIZIONE')}</th>
                      <th className="num">{tr('VENDUTO')}</th>
                      <th>{tr('FAMIGLIA')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {articles.length === 0 && (
                      <tr><td colSpan={4} className="cs-muted">{tr('Nessun articolo.')}</td></tr>
                    )}
                    {articles.map(a => (
                      <tr key={a.id}>
                        <td><span className="article-code">{a.code}</span></td>
                        <td className="cs-desc">{a.description || '-'}</td>
                        <td className="num">{a.revenue ? formatCurrency(a.revenue) : '-'}</td>
                        <td>
                          <select
                            className={`cs-cat-select ${a.manual ? 'manual' : ''}`}
                            value={a.manual ? a.category_id : ''}
                            onChange={e => handleArticleCategory(a.id, e.target.value)}
                          >
                            <option value="">{tr('Automatica: {name}', { name: catName(a.auto_category_id) })}</option>
                            {schedule.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {articlesTotal > PAGE && (
                <div className="cs-inline" style={{ justifyContent: 'flex-end' }}>
                  <button className="pd-btn pd-btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{tr('‹ Precedenti')}</button>
                  <span className="cs-muted">{tr('Pagina {p} di {n}', { p: page, n: Math.ceil(articlesTotal / PAGE) })}</span>
                  <button className="pd-btn pd-btn-sm" disabled={page * PAGE >= articlesTotal} onClick={() => setPage(p => p + 1)}>{tr('Successivi ›')}</button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default CommissionSchedules;
