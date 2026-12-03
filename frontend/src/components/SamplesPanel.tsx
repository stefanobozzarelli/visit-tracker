import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { tr } from '../i18n';
import '../styles/Samples.css';
import { ProjectPicker } from './ProjectPicker';

/**
 * "Campioni": list + add/edit of the samples of one project or one client.
 * From a project, client and supplier come from the project.
 * From a client, the supplier is picked among the client's companies and a project can be linked.
 */
type Props =
  | { projectId: string; clientId?: undefined; companies?: undefined; projects?: undefined; companyFilter?: undefined }
  | { clientId: string; projectId?: undefined; companies: { id: string; name: string }[]; projects: { id: string; label: string; company_id?: string }[]; companyFilter?: string };

const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d?: string | null) => {
  if (!d) return '';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
const EMPTY = { description: '', format: '', quantity: '', requested_date: today(), sent_date: '', status: 'richiesto', notes: '', company_id: '', project_id: '' };

export const SamplesPanel: React.FC<Props> = (props) => {
  const navigate = useNavigate();
  const [samples, setSamples] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<string | null>(null); // sample id, or 'new'
  const [form, setForm] = useState<typeof EMPTY>(EMPTY);
  const [saving, setSaving] = useState(false);

  const fromProject = !!props.projectId;

  const load = async () => {
    try {
      setLoading(true);
      const r = await apiService.getSamples(fromProject ? { project_id: props.projectId } : { client_id: props.clientId });
      setSamples(r.success && Array.isArray(r.data) ? r.data : []);
    } catch (e) {
      setError((e as Error).message || tr('Errore nel caricamento dei campioni'));
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [props.projectId, props.clientId]);

  const visible = useMemo(
    () => (props.companyFilter ? samples.filter(s => s.company_id === props.companyFilter) : samples),
    [samples, props.companyFilter],
  );

  const startNew = () => {
    setForm({ ...EMPTY, company_id: props.companyFilter || (props.companies?.length === 1 ? props.companies[0].id : '') });
    setEditing('new');
    setError('');
  };
  const startEdit = (s: any) => {
    setForm({
      description: s.description || '', format: s.format || '', quantity: s.quantity || '',
      requested_date: s.requested_date || '', sent_date: s.sent_date || '', status: s.status || 'richiesto',
      notes: s.notes || '', company_id: s.company_id || '', project_id: s.project_id || '',
    });
    setEditing(s.id);
    setError('');
  };
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const v = e.target.value;
    setForm(f => {
      const next = { ...f, [k]: v };
      if (k === 'sent_date' && v) next.status = 'inviato';
      if (k === 'status' && v === 'richiesto') next.sent_date = '';
      if (k === 'project_id' && v) {
        const p = props.projects?.find(x => x.id === v);
        if (p?.company_id) next.company_id = p.company_id;
      }
      return next;
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.description.trim()) { setError(tr('Indica articolo o descrizione')); return; }
    const body: Record<string, any> = {
      description: form.description, format: form.format, quantity: form.quantity,
      requested_date: form.requested_date || null, sent_date: form.sent_date || null,
      status: form.status, notes: form.notes,
    };
    if (fromProject) body.project_id = props.projectId;
    else {
      body.client_id = props.clientId;
      body.project_id = form.project_id || null;
      if (!form.project_id) body.company_id = form.company_id || null;
    }
    try {
      setSaving(true);
      if (editing === 'new') await apiService.createSample(body);
      else if (editing) await apiService.updateSample(editing, body);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err?.response?.data?.error || err.message || tr('Errore nel salvataggio'));
    } finally { setSaving(false); }
  };

  const markSent = async (s: any) => {
    try { await apiService.updateSample(s.id, { status: 'inviato', sent_date: today() }); await load(); }
    catch (err: any) { setError(err?.response?.data?.error || err.message); }
  };
  const remove = async (s: any) => {
    if (!window.confirm(tr('Eliminare il campione "{name}"?', { name: s.description }))) return;
    try { await apiService.deleteSample(s.id); setEditing(null); await load(); }
    catch (err: any) { setError(err?.response?.data?.error || err.message); }
  };

  const projectLabel = (s: any) => s.project ? (s.project.project_code || s.project.project_name || `#${s.project.project_number}`) : '';

  const formView = (
    <form className="smp-form" onSubmit={save}>
      <div className="smp-grid">
        <label className="smp-wide">{tr('Articolo o descrizione')} *
          <input value={form.description} onChange={set('description')} placeholder={tr('Es. Serie Pietra 60×120 grigio')} autoFocus />
        </label>
        {!fromProject && (
          <>
            <label>{tr('Progetto')}
              <ProjectPicker
                value={form.project_id}
                onChange={id => set('project_id')({ target: { value: id } } as any)}
                emptyLabel={tr('Nessun progetto')}
                options={props.projects!.map(p => ({ id: p.id, label: p.label }))}
              />
            </label>
            <label>{tr('Azienda')}
              <select value={form.company_id} onChange={set('company_id')} disabled={!!form.project_id}>
                <option value="">—</option>
                {props.companies!.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          </>
        )}
        <label>{tr('Formato')}<input value={form.format} onChange={set('format')} placeholder={tr('Es. 30×60')} /></label>
        <label>{tr('Quantità')}<input value={form.quantity} onChange={set('quantity')} placeholder={tr('Es. 2 pz')} /></label>
        <label>{tr('Data richiesta')}<input type="date" value={form.requested_date} onChange={set('requested_date')} /></label>
        <label>{tr('Stato')}
          <select value={form.status} onChange={set('status')}>
            <option value="richiesto">{tr('Richiesto')}</option>
            <option value="inviato">{tr('Inviato')}</option>
          </select>
        </label>
        <label>{tr('Data invio')}<input type="date" value={form.sent_date} onChange={set('sent_date')} /></label>
        <label className="smp-wide">{tr('Note')}<textarea rows={2} value={form.notes} onChange={set('notes')} /></label>
      </div>
      <div className="smp-actions">
        {editing && editing !== 'new' && (
          <button type="button" className="smp-btn smp-danger" onClick={() => remove(samples.find(s => s.id === editing))}>{tr('Elimina')}</button>
        )}
        <span className="smp-spacer" />
        <button type="button" className="smp-btn" onClick={() => setEditing(null)}>{tr('Annulla')}</button>
        <button type="submit" className="smp-btn smp-primary" disabled={saving}>{saving ? tr('Salvataggio…') : tr('Salva')}</button>
      </div>
    </form>
  );

  return (
    <div className="smp-panel">
      <div className="smp-head">
        <h2>{tr('Campioni ({n})', { n: visible.length })}</h2>
        {editing !== 'new' && <button className="smp-btn smp-primary" onClick={startNew}>+ {tr('Aggiungi campione')}</button>}
      </div>
      {error && <div className="smp-error">{error}</div>}
      {editing === 'new' && formView}
      {loading ? <p className="smp-empty">{tr('Caricamento…')}</p> : visible.length === 0 && editing !== 'new' ? (
        <p className="smp-empty">{tr('Nessun campione registrato.')}</p>
      ) : (
        <div className="smp-list">
          {visible.map(s => editing === s.id ? <div key={s.id}>{formView}</div> : (
            <div key={s.id} className="smp-row">
              <div className="smp-main" onClick={() => startEdit(s)} title={tr('Modifica')}>
                <div className="smp-title">
                  {s.description}
                  {s.format && <span className="smp-muted"> · {s.format}</span>}
                  {s.quantity && <span className="smp-muted"> · {s.quantity}</span>}
                </div>
                <div className="smp-sub">
                  {!fromProject && s.company?.name && <span>{s.company.name}</span>}
                  {s.requested_date && <span>{tr('Richiesto il {date}', { date: fmtDate(s.requested_date) })}</span>}
                  {s.sent_date && <span>{tr('Inviato il {date}', { date: fmtDate(s.sent_date) })}</span>}
                  {s.updated_by_name && <span className="smp-muted">{tr('Ultima modifica: {name}, {date}', { name: s.updated_by_name, date: fmtDate(s.updated_at) })}</span>}
                </div>
                {s.notes && <div className="smp-notes">{s.notes}</div>}
              </div>
              <div className="smp-side">
                {!fromProject && s.project && (
                  <button className="smp-link" onClick={() => navigate(`/projects/${s.project.id}`)}>{tr('Progetto {name}', { name: projectLabel(s) })} ›</button>
                )}
                <span className={`smp-badge ${s.status === 'inviato' ? 'sent' : 'req'}`}>{s.status === 'inviato' ? tr('Inviato') : tr('Richiesto')}</span>
                {s.status !== 'inviato' && <button className="smp-link" onClick={() => markSent(s)}>{tr('Segna inviato')}</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
