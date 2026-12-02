import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import '../styles/Samples.css';
import '../styles/Exclusives.css';

/**
 * "Condizioni generali" of a supplier (e.g. Cersaie 2027), written once:
 * - in the supplier card (companyIds = [that supplier], editable)
 * - in the client card, Quotazioni (companyIds = the client's suppliers, read only),
 *   with a button to start a new individual offer from them.
 */
const fmtDate = (d?: string | null) => {
  const m = d ? String(d).match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
const today = () => new Date().toISOString().slice(0, 10);
const EMPTY = { title: '', valid_from: '', valid_to: '', content: '' };

type Props = { companyIds: string[]; editable?: boolean; clientId?: string; title?: string };

export const GeneralConditionsPanel: React.FC<Props> = ({ companyIds, editable, clientId, title }) => {
  const navigate = useNavigate();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // id or 'new'
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const key = companyIds.join(',');

  const load = async () => {
    if (!companyIds.length) { setRows([]); setLoading(false); return; }
    try {
      setLoading(true);
      const r = await apiService.getGeneralConditions(companyIds);
      setRows(Array.isArray(r.data) ? r.data : []);
    } catch (e: any) { setError(e?.response?.data?.error || e.message || 'Errore nel caricamento'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const startEdit = (c?: any) => {
    setForm(c ? { title: c.title || '', valid_from: c.valid_from || '', valid_to: c.valid_to || '', content: c.content || '' } : EMPTY);
    setEditing(c ? c.id : 'new');
  };
  const save = async () => {
    setSaving(true); setError('');
    try {
      if (editing === 'new') await apiService.createGeneralCondition({ ...form, company_id: companyIds[0] });
      else if (editing) await apiService.updateGeneralCondition(editing, form);
      setEditing(null); await load();
    } catch (e: any) { setError(e?.response?.data?.error || e.message || 'Salvataggio non riuscito'); }
    finally { setSaving(false); }
  };
  const remove = async (c: any) => {
    if (!window.confirm(`Eliminare le condizioni "${c.title}"?`)) return;
    try { await apiService.deleteGeneralCondition(c.id); await load(); }
    catch (e: any) { setError(e?.response?.data?.error || e.message); }
  };

  const isCurrent = (c: any) => (!c.valid_from || c.valid_from <= today()) && (!c.valid_to || c.valid_to >= today());

  return (
    <div className="gc-panel">
      <div className="ex-sub">
        <h4>{title || 'Condizioni generali'} ({rows.length})</h4>
        {editable && editing !== 'new' && <button className="smp-link" onClick={() => startEdit()}>+ Nuove condizioni</button>}
      </div>
      {error && <div className="smp-error">{error}</div>}
      {editable && editing && (
        <div className="smp-form">
          <div className="smp-grid">
            <label>Titolo *<input value={form.title} autoFocus placeholder="Es. Cersaie 2027" onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></label>
            <label>Valide dal<input type="date" value={form.valid_from} onChange={e => setForm(f => ({ ...f, valid_from: e.target.value }))} /></label>
            <label>Valide fino al<input type="date" value={form.valid_to} onChange={e => setForm(f => ({ ...f, valid_to: e.target.value }))} /></label>
            <label className="smp-wide">Condizioni<textarea rows={6} value={form.content} placeholder="Sconti, prezzi, termini di pagamento, consegna…" onChange={e => setForm(f => ({ ...f, content: e.target.value }))} /></label>
          </div>
          <div className="smp-actions">
            <button className="smp-btn smp-primary" disabled={saving || !form.title.trim()} onClick={save}>{saving ? 'Salvataggio…' : 'Salva'}</button>
            <button className="smp-btn" onClick={() => setEditing(null)}>Annulla</button>
          </div>
        </div>
      )}
      {loading ? <div className="smp-empty">Caricamento…</div> : rows.length === 0 ? (
        <div className="smp-empty">{editable ? 'Nessuna condizione generale. Registrale una volta qui: compaiono in tutti i clienti di questa azienda.' : 'Nessuna condizione generale per le aziende del cliente.'}</div>
      ) : (
        <div className="ex-series">
          {rows.map(c => (
            <div key={c.id} className="gc-row">
              <div className="gc-top" onClick={() => setOpen(o => (o === c.id ? null : c.id))}>
                <span className="gc-caret">{open === c.id ? '▾' : '▸'}</span>
                <div className="ex-series-main">
                  <strong>{c.title}</strong>
                  <span className="smp-muted">
                    {!editable && companyIds.length > 1 ? `${c.company_name} · ` : ''}
                    {c.valid_from || c.valid_to ? `${c.valid_from ? `dal ${fmtDate(c.valid_from)} ` : ''}${c.valid_to ? `al ${fmtDate(c.valid_to)}` : ''}` : 'senza scadenza'}
                    {c.updated_by ? ` · ${c.updated_by}` : ''}
                  </span>
                </div>
                <span className={`ex-badge ${isCurrent(c) ? 'esclusiva' : 'none'}`}>{isCurrent(c) ? 'In vigore' : 'Non in vigore'}</span>
              </div>
              {open === c.id && (
                <div className="gc-body">
                  <div className="gc-content">{c.content || <span className="smp-muted">Nessun testo.</span>}</div>
                  <div className="smp-actions">
                    {clientId && <button className="smp-btn smp-primary" onClick={() => navigate(`/offers/new?clientId=${clientId}&companyId=${c.company_id}&conditionsId=${c.id}`)}>Nuova offerta da queste condizioni</button>}
                    {editable && <button className="smp-btn" onClick={() => startEdit(c)}>Modifica</button>}
                    {editable && <button className="smp-btn smp-danger" onClick={() => remove(c)}>Elimina</button>}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
