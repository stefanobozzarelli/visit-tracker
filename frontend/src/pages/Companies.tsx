import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSessionState, useScrollRestore } from '../hooks/useSessionState';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useFocusCard } from '../hooks/useFocusCard';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Company } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/restyle/ListRows.css';
import '../styles/Companies.css';
import { useT, tr } from '../i18n';
import { CountrySelect } from '../components/CountrySelect';

const SECTOR_OPTIONS = ['Tiles', 'Slabs', 'Bathroom Furniture'];
const RAPPORTO_OPTIONS = ['AGENZIA', 'PROCACCERIA', 'OCCASIONALE', 'CHIUSO'];

/** A checkbox for each company, to choose some of them. */
const CompanyChecks: React.FC<{
  companies: Company[]; exclude: string | null; selected: string[]; onChange: (ids: string[]) => void;
}> = ({ companies, exclude, selected, onChange }) => (
  <div className="co-group-list">
    {[...companies].filter(c => c.id !== exclude).sort((a, b) => a.name.localeCompare(b.name)).map(c => (
      <label key={c.id} className="co-group-item">
        <input
          type="checkbox"
          checked={selected.includes(c.id)}
          onChange={() => onChange(selected.includes(c.id) ? selected.filter(x => x !== c.id) : [...selected, c.id])}
        />
        {c.name}
      </label>
    ))}
  </div>
);

export const Companies: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // ?edit=<id>&back=<page>: edit a supplier opened from another page (e.g. a client meeting)
  const editParam = searchParams.get('edit');
  const back = (() => { const b = searchParams.get('back') || ''; return b.startsWith('/') && !b.startsWith('//') ? b : ''; })();
  const [focusId, setFocusId] = useState<string | null>(null);
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';

  const [companies, setCompanies] = useState<Company[]>([]);
  const [todos, setTodos] = useState<any[]>([]);
  const [companyVisits, setCompanyVisits] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: '', country: '', industry: '', rapporto: '', group_members: [] as string[], price_list_sources: [] as string[] });
  const [isAddingSector, setIsAddingSector] = useState(false);
  const [newSectorInput, setNewSectorInput] = useState('');
  const [search, setSearch] = useSessionState('companies__search', '');
  const [openMoreId, setOpenMoreId] = useState<string | null>(null);
  const [merge, setMerge] = useState<{ id: string; targetId: string; usage: { label: string }[] | null; busy: boolean } | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (openMoreId && moreRef.current && !moreRef.current.contains(e.target as Node)) setOpenMoreId(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [openMoreId]);

  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 4000); return () => clearTimeout(t); }
  }, [success]);

  useScrollRestore('companies', !isLoading);
  // After saving, the list opens on the supplier just changed
  useFocusCard(focusId, !isLoading && !showForm, () => setFocusId(null));

  useEffect(() => { loadData(); }, []);

  useEffect(() => {
    if (!editParam || isLoading || !isAdmin) return;
    const c = companies.find(x => x.id === editParam);
    if (c && editingId !== c.id) handleEdit(c);
  }, [editParam, isLoading, companies]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadData = async () => {
    try {
      setIsLoading(true);
      try { const r = await apiService.getCompanies(); if (r.success && r.data) setCompanies(r.data); } catch {}
      try { const r = await apiService.getMyTodos(); if (r.success && r.data) setTodos(Array.isArray(r.data) ? r.data : []); } catch {}
      try { const r = await apiService.getCompanyVisits(); if (r.success && r.data) setCompanyVisits(Array.isArray(r.data) ? r.data : []); } catch {}
    } catch { setError(tr('Errore nel caricamento dei dati')); } finally { setIsLoading(false); }
  };

  // Existing sectors for dropdown
  const sectors = useMemo(() => {
    const fromData = companies.map(c => c.industry).filter(Boolean) as string[];
    return [...new Set([...SECTOR_OPTIONS, ...fromData])].sort();
  }, [companies]);

  // Last visit (company meeting) per company
  const lastVisits = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of companies) {
      const visits = companyVisits.filter((v: any) => v.company_id === c.id);
      if (visits.length > 0) {
        const last = visits.reduce((latest: any, v: any) => {
          if (!latest) return v;
          return new Date(v.date) > new Date(latest.date) ? v : latest;
        }, null);
        if (last) map.set(c.id, new Date(last.date).toLocaleDateString('it-IT'));
      }
    }
    return map;
  }, [companies, companyVisits]);

  const filtered = useMemo(() => {
    let list = [...companies];
    if (search) list = list.filter(c => c.name.toLowerCase().includes(search.toLowerCase()));
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [companies, search]);

  // Rows of the table: each group (e.g. "Gruppo ABK") is followed by its
  // companies, indented; the other companies are listed normally
  const rows = useMemo(() => {
    const byName = (a: Company, b: Company) => a.name.localeCompare(b.name);
    const byId = new Map(companies.map(c => [c.id, c]));
    const matches = (c: Company) => !search || c.name.toLowerCase().includes(search.toLowerCase());
    const groups = companies.filter(c => (c.group_members || []).some(id => byId.has(id) && id !== c.id)).sort(byName);
    const isGroup = new Set(groups.map(g => g.id));
    const memberOf = new Map<string, string>();
    for (const g of groups) {
      for (const id of g.group_members || []) {
        if (!memberOf.has(id) && byId.has(id) && id !== g.id && !isGroup.has(id)) memberOf.set(id, g.id);
      }
    }
    const out: { company: Company; kind: 'group' | 'member' | 'plain'; count?: number }[] = [];
    for (const c of [...companies].sort(byName)) {
      if (isGroup.has(c.id)) {
        const members = (c.group_members || []).filter(id => memberOf.get(id) === c.id).map(id => byId.get(id)!).sort(byName);
        const shown = matches(c) ? members : members.filter(matches);
        if (!matches(c) && !shown.length) continue;
        out.push({ company: c, kind: 'group', count: members.length });
        shown.forEach(m => out.push({ company: m, kind: 'member' }));
      } else if (!memberOf.has(c.id) && matches(c)) {
        out.push({ company: c, kind: 'plain' });
      }
    }
    return out;
  }, [companies, search]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const savedId = editingId;
      if (editingId) {
        await apiService.updateCompany(editingId, { ...formData, group_members: formData.group_members.length ? formData.group_members : null } as any);
        setSuccess(tr('Fornitore aggiornato'));
        if (back) { navigate(back, { state: searchParams.get('focus') ? { focusId: searchParams.get('focus') } : undefined }); return; }
        setFocusId(savedId);
      } else {
        await apiService.createCompany(formData.name, formData.country, formData.industry);
        // Update rapporto and group separately if set
        if (formData.rapporto || formData.group_members.length || formData.price_list_sources.length) {
          const res = await apiService.getCompanies();
          const newCompany = res.data?.find((c: Company) => c.name === formData.name);
          if (newCompany) {
            await apiService.updateCompany(newCompany.id, {
              rapporto: formData.rapporto || undefined,
              group_members: formData.group_members.length ? formData.group_members : null,
              price_list_sources: formData.price_list_sources,
            } as any);
          }
        }
        setSuccess(tr('Fornitore creato'));
      }
      resetForm();
      loadData();
    } catch (err) { setError((err as Error).message); }
  };

  const handleEdit = (company: Company) => {
    setOpenMoreId(null);
    setFormData({
      name: company.name, country: company.country, industry: company.industry || '', rapporto: company.rapporto || '',
      group_members: company.group_members || [],
      price_list_sources: company.price_list_sources || [],
    });
    setEditingId(company.id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const apiError = (err: any) => err?.response?.data?.error || (err as Error).message;

  const handleDelete = async (id: string) => {
    setOpenMoreId(null);
    setError('');
    const name = companies.find(c => c.id === id)?.name || tr('questo fornitore');
    if (!confirm(tr('Eliminare {name}?', { name }))) return;
    try {
      await apiService.deleteCompany(id);
      setSuccess(tr('{name} eliminata', { name }));
      loadData();
    } catch (err) {
      setError(apiError(err));
      // still used somewhere: offer to merge it into another company
      if ((err as any)?.response?.status === 409) openMerge(id);
    }
  };

  const openMerge = async (id: string) => {
    setOpenMoreId(null);
    setMerge({ id, targetId: '', usage: null, busy: false });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const r = await apiService.getCompanyUsage(id);
      setMerge(m => (m && m.id === id ? { ...m, usage: r.data || [] } : m));
    } catch { setMerge(m => (m && m.id === id ? { ...m, usage: [] } : m)); }
  };

  const handleMerge = async () => {
    if (!merge?.targetId) return;
    const source = companies.find(c => c.id === merge.id);
    const target = companies.find(c => c.id === merge.targetId);
    if (!confirm(tr('Spostare tutto di {source} su {target} ed eliminare {source}?', { source: source?.name || '', target: target?.name || '' }))) return;
    setMerge({ ...merge, busy: true });
    try {
      await apiService.mergeCompany(merge.id, merge.targetId);
      setError('');
      setSuccess(tr('{source} unita a {target}', { source: source?.name || '', target: target?.name || '' }));
      setMerge(null);
      loadData();
    } catch (err) {
      setError(apiError(err));
      setMerge(m => (m ? { ...m, busy: false } : m));
    }
  };

  const resetForm = () => {
    if (searchParams.get('edit')) {
      const next = new URLSearchParams(searchParams); next.delete('edit'); next.delete('back'); next.delete('focus');
      setSearchParams(next, { replace: true });
    }
    setFormData({ name: '', country: '', industry: '', rapporto: '', group_members: [], price_list_sources: [] });
    setEditingId(null);
    setShowForm(false);
    setIsAddingSector(false);
    setNewSectorInput('');
  };

  if (isLoading) return <div className="co-page lr-page"><div className="lr-loading">{tr('Caricamento fornitori...')}</div></div>;

  return (
    <div className="co-page lr-page">
      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-soft">{filtered.length !== 1 ? tr('{n} fornitori', { n: filtered.length }) : tr('{n} fornitore', { n: 1 })}</span>
          </div>
          <h1 className="pd-title">{t('page.companies')}</h1>
          <p className="pd-subtitle">{tr('Marchi rappresentati e anagrafica fornitori')}</p>
        </div>
        {isAdmin && (
          <div className="lr-hero-actions">
            <button className="pd-btn pd-btn-primary" onClick={() => { resetForm(); setShowForm(true); }}>{tr('+ Aggiungi fornitore')}</button>
          </div>
        )}
      </header>

      {error && <div className="co-alert co-alert-error">{error}</div>}
      {success && <div className="co-alert co-alert-success">{success}</div>}

      {/* Form */}
      {showForm && isAdmin && (
        <div className="pd-card co-form-card" style={{ '--pd-accent': 'var(--pantone-tibetan-red)' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>{editingId ? '✎' : '+'}</span>{editingId ? tr('Modifica fornitore') : tr('Aggiungi nuovo fornitore')}</h3>
          <form onSubmit={handleSubmit}>
            <div className="co-form-row">
              <div className="co-form-group">
                <label>{tr('Nome fornitore *')}</label>
                <input type="text" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} required />
              </div>
              <div className="co-form-group">
                <label>{tr('Paese *')}</label>
                <CountrySelect value={formData.country} onChange={country => setFormData(f => ({ ...f, country }))} required />
              </div>
              <div className="co-form-group">
                <label>{tr('Settore')}</label>
                {isAddingSector ? (
                  <div className="co-sector-add">
                    <input type="text" value={newSectorInput} onChange={e => setNewSectorInput(e.target.value)} placeholder={tr('Nuovo settore...')} autoFocus />
                    <button type="button" className="co-sector-btn" onClick={() => {
                      if (newSectorInput.trim()) { setFormData({ ...formData, industry: newSectorInput.trim() }); setIsAddingSector(false); setNewSectorInput(''); }
                    }}>OK</button>
                    <button type="button" className="co-sector-btn cancel" onClick={() => { setIsAddingSector(false); setNewSectorInput(''); }}>X</button>
                  </div>
                ) : (
                  <select value={formData.industry} onChange={e => {
                    if (e.target.value === '__add_new__') setIsAddingSector(true);
                    else setFormData({ ...formData, industry: e.target.value });
                  }}>
                    <option value="">{tr('Seleziona settore...')}</option>
                    {sectors.map(s => <option key={s} value={s}>{s}</option>)}
                    <option value="__add_new__">{tr('+ Aggiungi nuovo settore...')}</option>
                  </select>
                )}
              </div>
              {isAdmin && (
                <div className="co-form-group">
                  <label>{tr('Rapporto')}</label>
                  <select value={formData.rapporto} onChange={e => setFormData({ ...formData, rapporto: e.target.value })}>
                    <option value="">{tr('Seleziona...')}</option>
                    {RAPPORTO_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              )}
            </div>
            {isAdmin && (
              <div className="co-form-group co-group">
                <label>{tr('Gruppo per le statistiche')}</label>
                <p className="co-group-hint">
                  {tr('Solo se questa voce è un gruppo che serve per le statistiche (per esempio "Gruppo ABK"): spunta le aziende che ne fanno parte. Scegliendo il gruppo in fatturato, provvigioni e articoli vedrai i dati di tutte queste aziende insieme. Non cambia i listini.')}
                </p>
                <CompanyChecks companies={companies} exclude={editingId} selected={formData.group_members}
                  onChange={ids => setFormData(f => ({ ...f, group_members: ids }))} />
              </div>
            )}
            {isAdmin && (
              <div className="co-form-group co-group">
                <label>{tr('Usa anche i listini di')}</label>
                <p className="co-group-hint">
                  {tr('Se questa azienda fattura articoli di altre aziende (per esempio ABK Group, che vende i prodotti di Abk, Flaviker, Versace...), spunta le aziende di cui usare i listini. Le righe delle sue fatture verranno abbinate anche agli articoli di quei listini.')}
                </p>
                <CompanyChecks companies={companies} exclude={editingId} selected={formData.price_list_sources}
                  onChange={ids => setFormData(f => ({ ...f, price_list_sources: ids }))} />
              </div>
            )}
            <div className="co-form-actions">
              <button type="submit" className="pd-btn pd-btn-primary">{editingId ? tr('Salva modifiche') : tr('Crea fornitore')}</button>
              <button type="button" className="pd-btn" onClick={() => { if (back && editParam) navigate(back, { state: searchParams.get('focus') ? { focusId: searchParams.get('focus') } : undefined }); else resetForm(); }}>{tr('Annulla')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Merge a duplicate into another company */}
      {merge && isAdmin && (() => {
        const source = companies.find(c => c.id === merge.id);
        if (!source) return null;
        const lower = source.name.trim().toLowerCase();
        const others = companies.filter(c => c.id !== merge.id).sort((a, b) => {
          const sa = a.name.trim().toLowerCase() === lower ? 0 : 1;
          const sb = b.name.trim().toLowerCase() === lower ? 0 : 1;
          return sa - sb || a.name.localeCompare(b.name);
        });
        return (
          <div className="pd-card co-form-card" style={{ '--pd-accent': 'var(--pantone-sudan-brown)' } as React.CSSProperties}>
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>⇄</span>{tr('Unisci {name} a…', { name: source.name })}</h3>
            <p className="co-group-hint">
              {tr('Visite, report, fatture, offerte, articoli e ogni altro collegamento di')} <strong>{source.name}</strong> {tr("vengono spostati sull'azienda che scegli, poi")} <strong>{source.name}</strong> {tr('viene eliminata.')}
            </p>
            <p className="co-group-hint">
              {merge.usage === null ? tr('Controllo cosa usa questa azienda…')
                : merge.usage.length ? tr('Da spostare: {list}.', { list: merge.usage.map(u => u.label).join(', ') })
                : tr('Non è usata da nessuna parte: puoi anche semplicemente eliminarla.')}
            </p>
            <div className="co-form-row">
              <div className="co-form-group">
                <label>{tr('Azienda da tenere')}</label>
                <select value={merge.targetId} onChange={e => setMerge({ ...merge, targetId: e.target.value })}>
                  <option value="">{tr('Scegli…')}</option>
                  {others.map(c => <option key={c.id} value={c.id}>{c.name}{c.country ? ` (${c.country})` : ''}</option>)}
                </select>
              </div>
            </div>
            <div className="co-form-actions">
              <button type="button" className="pd-btn pd-btn-primary" disabled={!merge.targetId || merge.busy} onClick={handleMerge}>
                {merge.busy ? tr('Unisco…') : tr('Unisci ed elimina')}
              </button>
              <button type="button" className="pd-btn" onClick={() => setMerge(null)}>{tr('Annulla')}</button>
            </div>
          </div>
        );
      })()}

      {/* Search */}
      <div className="lr-filters">
        <div className="lr-filters-row">
          <input type="text" placeholder={tr('Cerca fornitori...')} value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {/* List: one box per supplier */}
      {filtered.length === 0 ? (
        <div className="lr-empty">
          <div className="lr-empty-text">{tr('Nessun fornitore trovato')}</div>
          <div className="lr-empty-hint">{tr('Prova a modificare la ricerca')}</div>
        </div>
      ) : (
        <div className="lr-list">
          {rows.map(({ company, kind, count }) => {
            const lastVisit = lastVisits.get(company.id);
            return (
              <div
                key={company.id}
                data-card-id={company.id}
                className={`lr-card${kind === 'group' ? ' co-card-group' : kind === 'member' ? ' co-card-member' : ''}`}
                onDoubleClick={() => navigate(`/companies/${company.id}`)}
              >
                <div className="lr-main">
                  {(kind === 'group' || company.rapporto) && (
                    <div className="lr-top">
                      {kind === 'group' && <span className="co-group-badge">{tr('Gruppo · {n} aziende', { n: count ?? 0 })}</span>}
                      {isAdmin && company.rapporto && (
                        <span className={`co-rapporto-badge rapporto-${company.rapporto.toLowerCase()}`}>{company.rapporto}</span>
                      )}
                    </div>
                  )}
                  <div className="lr-title">
                    {kind === 'member' && <span className="co-member-mark" aria-hidden="true">└</span>}
                    {company.name}
                  </div>
                </div>

                <dl className={`lr-facts${isAdmin ? '' : ' co-facts-3'}`}>
                  <div><dt>{tr('Paese')}</dt><dd>{company.country || <span className="lr-muted">-</span>}</dd></div>
                  <div><dt>{tr('Settore')}</dt><dd>{company.industry || <span className="lr-muted">-</span>}</dd></div>
                  {isAdmin && (
                    <div><dt>{tr('Rapporto')}</dt><dd>{company.rapporto || <span className="lr-muted">-</span>}</dd></div>
                  )}
                  <div><dt>{tr('Ultimo incontro')}</dt><dd>{lastVisit || <span className="lr-muted">-</span>}</dd></div>
                </dl>

                <div className="lr-side" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                  <div className="lr-actions">
                    <button className="lr-btn primary" onClick={() => navigate(`/companies/${company.id}`)}>{tr('Visualizza')}</button>
                    {isAdmin && (
                      <>
                        <button className="lr-btn" onClick={() => handleEdit(company)}>{tr('Modifica')}</button>
                        <button className="lr-btn" onClick={() => openMerge(company.id)}>{tr('Unisci a…')}</button>
                        <button className="lr-btn danger" onClick={() => handleDelete(company.id)}>{tr('Elimina')}</button>
                      </>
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
