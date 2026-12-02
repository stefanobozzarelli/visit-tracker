import React, { useEffect, useState } from 'react';
import { apiService } from '../services/api';
import '../styles/Samples.css';
import '../styles/Exclusives.css';

/**
 * "Esclusive" section of the client card: for each supplier the client works
 * with, exclusive or not (territory, validity, notes) and the series granted
 * in exclusive, with the decision they come from (e.g. Cersaie 2027).
 */
const fmtDate = (d?: string | null) => {
  const m = d ? String(d).match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
const EXCL_LABEL: Record<string, string> = { esclusiva: 'Esclusiva', non_esclusiva: 'Non esclusiva' };
const EMPTY_TERMS = { exclusivity: '', territory: '', valid_from: '', valid_to: '', notes: '' };
const EMPTY_SERIES = { series: '', decision: '', valid_to: '', notes: '' };

export const ExclusivesPanel: React.FC<{ clientId: string; companies: { id: string; name: string }[]; companyFilter?: string }> = ({ clientId, companies, companyFilter }) => {
  const [terms, setTerms] = useState<any[]>([]);
  const [series, setSeries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editTerms, setEditTerms] = useState<string | null>(null); // company id
  const [termsForm, setTermsForm] = useState(EMPTY_TERMS);
  const [editSeries, setEditSeries] = useState<{ companyId: string; id: string } | null>(null); // id 'new' to add
  const [seriesForm, setSeriesForm] = useState(EMPTY_SERIES);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      setLoading(true);
      const r = await apiService.getClientTerms(clientId);
      setTerms(r.data?.terms || []);
      setSeries(r.data?.series || []);
    } catch (e: any) {
      setError(e?.response?.data?.error || e.message || 'Errore nel caricamento');
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<any>) => {
    setSaving(true); setError('');
    try { await fn(); await load(); return true; }
    catch (e: any) { setError(e?.response?.data?.error || e.message || 'Salvataggio non riuscito'); return false; }
    finally { setSaving(false); }
  };

  const openTerms = (companyId: string) => {
    const t = terms.find(x => x.company_id === companyId) || {};
    setTermsForm({ exclusivity: t.exclusivity || '', territory: t.territory || '', valid_from: t.valid_from || '', valid_to: t.valid_to || '', notes: t.notes || '' });
    setEditTerms(companyId); setEditSeries(null);
  };
  const saveTerms = async () => {
    if (editTerms && await run(() => apiService.saveClientTerms(clientId, editTerms, termsForm))) setEditTerms(null);
  };
  const openSeries = (companyId: string, s?: any) => {
    setSeriesForm(s ? { series: s.series || '', decision: s.decision || '', valid_to: s.valid_to || '', notes: s.notes || '' } : EMPTY_SERIES);
    setEditSeries({ companyId, id: s ? s.id : 'new' }); setEditTerms(null);
  };
  const saveSeries = async () => {
    if (!editSeries) return;
    const ok = await run(() => editSeries.id === 'new'
      ? apiService.createExclusiveSeries(clientId, { ...seriesForm, company_id: editSeries.companyId })
      : apiService.updateExclusiveSeries(editSeries.id, seriesForm));
    if (ok) setEditSeries(null);
  };
  const removeSeries = async (s: any) => {
    if (!window.confirm(`Eliminare la serie ${s.series}?`)) return;
    await run(() => apiService.deleteExclusiveSeries(s.id));
  };

  const shown = companyFilter ? companies.filter(c => c.id === companyFilter) : companies;
  if (loading) return <div className="cd-card"><div className="cd-empty">Caricamento…</div></div>;
  if (!shown.length) return <div className="cd-card"><div className="cd-empty">Il cliente non è collegato a nessuna azienda.</div></div>;

  return (
    <div className="ex-wrap">
      {error && <div className="smp-error">{error}</div>}
      {shown.map(c => {
        const t = terms.find(x => x.company_id === c.id);
        const list = series.filter(s => s.company_id === c.id);
        return (
          <div key={c.id} className="ex-card">
            <div className="ex-head">
              <h3>{c.name}</h3>
              <span className={`ex-badge ${t?.exclusivity || 'none'}`}>{t?.exclusivity ? EXCL_LABEL[t.exclusivity] : 'Esclusiva non indicata'}</span>
              <span className="smp-spacer" />
              {editTerms !== c.id && <button className="smp-btn" onClick={() => openTerms(c.id)}>Modifica rapporto</button>}
            </div>

            {editTerms === c.id ? (
              <div className="smp-form">
                <div className="smp-grid">
                  <label>Rapporto
                    <select value={termsForm.exclusivity} onChange={e => setTermsForm(f => ({ ...f, exclusivity: e.target.value }))}>
                      <option value="">Non indicato</option>
                      <option value="esclusiva">Esclusiva</option>
                      <option value="non_esclusiva">Non esclusiva</option>
                    </select>
                  </label>
                  <label>Valida dal<input type="date" value={termsForm.valid_from} onChange={e => setTermsForm(f => ({ ...f, valid_from: e.target.value }))} /></label>
                  <label>Valida fino al<input type="date" value={termsForm.valid_to} onChange={e => setTermsForm(f => ({ ...f, valid_to: e.target.value }))} /></label>
                  <label className="smp-wide">Territorio<input value={termsForm.territory} placeholder="Es. Corea del Sud, area Seoul" onChange={e => setTermsForm(f => ({ ...f, territory: e.target.value }))} /></label>
                  <label className="smp-wide">Note<textarea rows={2} value={termsForm.notes} onChange={e => setTermsForm(f => ({ ...f, notes: e.target.value }))} /></label>
                </div>
                <div className="smp-actions">
                  <button className="smp-btn smp-primary" disabled={saving} onClick={saveTerms}>{saving ? 'Salvataggio…' : 'Salva'}</button>
                  <button className="smp-btn" onClick={() => setEditTerms(null)}>Annulla</button>
                </div>
              </div>
            ) : (t && (t.territory || t.valid_from || t.valid_to || t.notes)) ? (
              <div className="ex-facts">
                {t.territory && <span><b>Territorio:</b> {t.territory}</span>}
                {(t.valid_from || t.valid_to) && <span><b>Validità:</b> {t.valid_from ? `dal ${fmtDate(t.valid_from)} ` : ''}{t.valid_to ? `al ${fmtDate(t.valid_to)}` : ''}</span>}
                {t.notes && <span className="ex-notes">{t.notes}</span>}
                {t.updated_by && <span className="smp-muted">Aggiornato da {t.updated_by}</span>}
              </div>
            ) : null}

            <div className="ex-sub">
              <h4>Serie in esclusiva ({list.length})</h4>
              {!(editSeries?.companyId === c.id) && <button className="smp-link" onClick={() => openSeries(c.id)}>+ Aggiungi serie</button>}
            </div>
            {editSeries?.companyId === c.id && (
              <div className="smp-form">
                <div className="smp-grid">
                  <label>Serie *<input value={seriesForm.series} autoFocus onChange={e => setSeriesForm(f => ({ ...f, series: e.target.value }))} /></label>
                  <label>Decisione<input value={seriesForm.decision} placeholder="Es. Cersaie 2027" onChange={e => setSeriesForm(f => ({ ...f, decision: e.target.value }))} /></label>
                  <label>Valida fino al<input type="date" value={seriesForm.valid_to} onChange={e => setSeriesForm(f => ({ ...f, valid_to: e.target.value }))} /></label>
                  <label className="smp-wide">Note<textarea rows={2} value={seriesForm.notes} onChange={e => setSeriesForm(f => ({ ...f, notes: e.target.value }))} /></label>
                </div>
                <div className="smp-actions">
                  <button className="smp-btn smp-primary" disabled={saving || !seriesForm.series.trim()} onClick={saveSeries}>{saving ? 'Salvataggio…' : 'Salva'}</button>
                  <button className="smp-btn" onClick={() => setEditSeries(null)}>Annulla</button>
                </div>
              </div>
            )}
            {list.length === 0 ? <div className="smp-empty">Nessuna serie in esclusiva.</div> : (
              <div className="ex-series">
                {list.map(s => (
                  <div key={s.id} className="ex-series-row">
                    <div className="ex-series-main">
                      <strong>{s.series}</strong>
                      <span className="smp-muted">{[s.decision, s.valid_to ? `fino al ${fmtDate(s.valid_to)}` : ''].filter(Boolean).join(' · ')}</span>
                      {s.notes && <div className="ex-notes">{s.notes}</div>}
                    </div>
                    <button className="smp-link" onClick={() => openSeries(c.id, s)}>Modifica</button>
                    <button className="smp-link smp-danger" onClick={() => removeSeries(s)}>Elimina</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
