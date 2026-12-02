import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink } from '../utils/openSignedLink';
import { tr } from '../i18n';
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
const fmtSize = (n?: number) => (!n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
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
  const [newFiles, setNewFiles] = useState<File[]>([]); // files chosen in the form, uploaded on save
  const [uploading, setUploading] = useState<string | null>(null); // condition id receiving files
  const key = companyIds.join(',');

  const load = async () => {
    if (!companyIds.length) { setRows([]); setLoading(false); return; }
    try {
      setLoading(true);
      const r = await apiService.getGeneralConditions(companyIds);
      setRows(Array.isArray(r.data) ? r.data : []);
    } catch (e: any) { setError(e?.response?.data?.error || e.message || tr('Errore nel caricamento')); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const startEdit = (c?: any) => {
    setForm(c ? { title: c.title || '', valid_from: c.valid_from || '', valid_to: c.valid_to || '', content: c.content || '' } : EMPTY);
    setEditing(c ? c.id : 'new');
    setNewFiles([]);
  };
  const uploadAll = async (id: string, files: File[]) => {
    for (const f of files) await apiService.uploadGeneralConditionFile(id, f);
  };
  const save = async () => {
    setSaving(true); setError('');
    try {
      let id = editing;
      if (editing === 'new') id = (await apiService.createGeneralCondition({ ...form, company_id: companyIds[0] })).data?.id;
      else if (editing) await apiService.updateGeneralCondition(editing, form);
      if (id && newFiles.length) await uploadAll(id, newFiles);
      setEditing(null); setNewFiles([]); await load();
      if (id) setOpen(id);
    } catch (e: any) { setError(e?.response?.data?.error || e.message || tr('Salvataggio non riuscito')); }
    finally { setSaving(false); }
  };
  const remove = async (c: any) => {
    if (!window.confirm(tr('Eliminare le condizioni "{title}"?', { title: c.title }))) return;
    try { await apiService.deleteGeneralCondition(c.id); await load(); }
    catch (e: any) { setError(e?.response?.data?.error || e.message); }
  };

  const addFiles = async (c: any, files: FileList | null) => {
    if (!files || !files.length) return;
    setUploading(c.id); setError('');
    try { await uploadAll(c.id, Array.from(files)); await load(); }
    catch (e: any) { setError(e?.response?.data?.error || e.message || tr('Caricamento del file non riuscito')); }
    finally { setUploading(null); }
  };
  const removeFile = async (c: any, f: any) => {
    if (!window.confirm(tr('Eliminare il file "{name}"?', { name: f.filename }))) return;
    try { await apiService.deleteGeneralConditionFile(c.id, f.id); await load(); }
    catch (e: any) { setError(e?.response?.data?.error || e.message); }
  };

  const isCurrent = (c: any) => (!c.valid_from || c.valid_from <= today()) && (!c.valid_to || c.valid_to >= today());

  return (
    <div className="gc-panel">
      <div className="ex-sub">
        <h4>{title || tr('Condizioni generali')} ({rows.length})</h4>
        {editable && editing !== 'new' && <button className="smp-link" onClick={() => startEdit()}>+ {tr('Nuove condizioni')}</button>}
      </div>
      {error && <div className="smp-error">{error}</div>}
      {editable && editing && (
        <div className="smp-form">
          <div className="smp-grid">
            <label>{tr('Titolo')} *<input value={form.title} autoFocus placeholder={tr('Es. Cersaie 2027')} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></label>
            <label>{tr('Valide dal')}<input type="date" value={form.valid_from} onChange={e => setForm(f => ({ ...f, valid_from: e.target.value }))} /></label>
            <label>{tr('Valide fino al')}<input type="date" value={form.valid_to} onChange={e => setForm(f => ({ ...f, valid_to: e.target.value }))} /></label>
            <label className="smp-wide">{tr('Condizioni')}<textarea rows={6} value={form.content} placeholder={tr('Sconti, prezzi, termini di pagamento, consegna…')} onChange={e => setForm(f => ({ ...f, content: e.target.value }))} /></label>
            <label className="smp-wide">{tr('File (PDF, Excel, immagini…)')}
              <input type="file" multiple onChange={e => { const l = Array.from(e.target.files || []); setNewFiles(p => [...p, ...l]); e.target.value = ''; }} />
              {newFiles.length > 0 && (
                <span className="gc-newfiles">
                  {newFiles.map((f, i) => (
                    <span key={i} className="gc-file">📎 {f.name} <span className="smp-muted">{fmtSize(f.size)}</span>
                      <button type="button" className="gc-file-x" title={tr('Togli')} onClick={() => setNewFiles(p => p.filter((_, j) => j !== i))}>×</button>
                    </span>
                  ))}
                </span>
              )}
            </label>
          </div>
          <div className="smp-actions">
            <button className="smp-btn smp-primary" disabled={saving || !form.title.trim()} onClick={save}>{saving ? tr('Salvataggio…') : tr('Salva')}</button>
            <button className="smp-btn" onClick={() => setEditing(null)}>{tr('Annulla')}</button>
          </div>
        </div>
      )}
      {loading ? <div className="smp-empty">{tr('Caricamento…')}</div> : rows.length === 0 ? (
        <div className="smp-empty">{editable ? tr('Nessuna condizione generale. Registrale una volta qui: compaiono in tutti i clienti di questa azienda.') : tr('Nessuna condizione generale per le aziende del cliente.')}</div>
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
                    {c.valid_from || c.valid_to ? `${c.valid_from ? tr('dal {date}', { date: fmtDate(c.valid_from) }) + ' ' : ''}${c.valid_to ? tr('al {date}', { date: fmtDate(c.valid_to) }) : ''}` : tr('senza scadenza')}
                    {c.updated_by ? ` · ${c.updated_by}` : ''}
                    {c.attachments?.length ? ` · 📎 ${c.attachments.length}` : ''}
                  </span>
                </div>
                <span className={`ex-badge ${isCurrent(c) ? 'esclusiva' : 'none'}`}>{isCurrent(c) ? tr('In vigore') : tr('Non in vigore')}</span>
              </div>
              {open === c.id && (
                <div className="gc-body">
                  <div className="gc-content">{c.content || <span className="smp-muted">{tr('Nessun testo.')}</span>}</div>
                  {(c.attachments?.length > 0 || editable) && (
                    <div className="gc-files">
                      {(c.attachments || []).map((f: any) => (
                        <span key={f.id} className="gc-file">
                          <button type="button" className="gc-file-name" onClick={() => openSignedLink(() => apiService.getGeneralConditionFileUrl(c.id, f.id))}>📎 {f.filename}</button>
                          <span className="smp-muted">{fmtSize(f.file_size)}</span>
                          {editable && <button type="button" className="gc-file-x" title={tr('Elimina il file')} onClick={() => removeFile(c, f)}>×</button>}
                        </span>
                      ))}
                      {editable && (
                        <label className="smp-btn gc-file-add">
                          {uploading === c.id ? tr('Caricamento…') : '+ ' + tr('Allega file')}
                          <input type="file" multiple hidden disabled={uploading === c.id} onChange={e => { addFiles(c, e.target.files); e.target.value = ''; }} />
                        </label>
                      )}
                    </div>
                  )}
                  <div className="smp-actions">
                    {clientId && <button className="smp-btn smp-primary" onClick={() => navigate(`/offers/new?clientId=${clientId}&companyId=${c.company_id}&conditionsId=${c.id}`)}>{tr('Nuova offerta da queste condizioni')}</button>}
                    {editable && <button className="smp-btn" onClick={() => startEdit(c)}>{tr('Modifica')}</button>}
                    {editable && <button className="smp-btn smp-danger" onClick={() => remove(c)}>{tr('Elimina')}</button>}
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
