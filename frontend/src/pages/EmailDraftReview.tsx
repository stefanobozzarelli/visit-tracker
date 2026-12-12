import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, Company, User } from '../types';
import { SearchSelect, SearchOption } from '../components/SearchSelect';
import { EmailTargetPicker, openTodoOptions, saveLabel, doneTitle } from '../components/EmailTargetPicker';
import { tr, useT } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/restyle/FormChrome.css';
import '../styles/TodoForm.css';
import '../styles/restyle/OutlookAddin.css';

/**
 * Emails forwarded to the TradeFlow address (attivita@…): the AI proposals wait here until the user
 * reviews, edits and creates them. /email-proposte lists the pending ones, /email-proposte/:id reviews one.
 */
type Draft = {
  key: string; selected: boolean; title: string; description: string; clientId: string; companyId: string;
  assignedTo: string; dueDate: string; priority: number; category: string;
  // 'existing': the email is added as a sviluppo of the open Da Fare targetId
  mode: 'new' | 'existing'; targetId: string; updateText: string;
};
type ServerDraft = {
  id: string; subject: string; from_address: string; sent_at: string; summary: string; body: string;
  tasks: any[]; attachments: { name: string; size: number; key: string }[]; status: string;
  created: { id: string; title: string; update?: boolean }[]; created_at: string;
};

let seq = 0;
const newDraft = (d: Partial<Draft>): Draft => ({
  key: `e${++seq}`, selected: true, title: '', description: '', clientId: '', companyId: '',
  assignedTo: '', dueDate: '', priority: 1, category: 'work', mode: 'new', targetId: '', updateText: '', ...d,
});
const joinText = (title: string, description: string) => [title.trim(), description.trim()].filter(Boolean).join('\n');
const fmtSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtDate = (v: string, lang: string) => {
  const d = new Date(v);
  return isNaN(d.getTime()) ? v : d.toLocaleString(lang === 'zh' ? 'zh-CN' : lang === 'en' ? 'en-GB' : 'it-IT', { dateStyle: 'medium', timeStyle: 'short' });
};

const EmailDraftList: React.FC = () => {
  const { lang } = useT();
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { apiService.getEmailDrafts().then(setRows).catch(() => setRows([])); }, []);
  return (
    <div className="pd-page fc-page ol-page ol-review todo-form-container">
      <header className="pd-hero fc-hero">
        <div className="fc-hero-main">
          <span className="fc-hero-icon" aria-hidden>✉</span>
          <div className="pd-hero-main">
            <h1 className="pd-title">{tr('Proposte da email')}</h1>
            <p className="pd-subtitle">{tr('Attività proposte dalle email inoltrate a TradeFlow, da rivedere prima di crearle')}</p>
          </div>
        </div>
      </header>
      {rows === null ? <p className="fc-hint">{tr('Caricamento...')}</p> : rows.length === 0 ? (
        <section className="pd-card fc-palm"><p className="fc-hint" style={{ margin: 0 }}>{tr('Nessuna proposta da rivedere.')}</p></section>
      ) : (
        <div className="ol-done-list">
          {rows.map(r => (
            <Link key={r.id} to={`/email-proposte/${r.id}`} className="ol-done-row" style={{ textDecoration: 'none' }}>
              <span className="ol-done-name">{r.subject}</span>
              <span className="fc-hint" style={{ margin: 0 }}>{r.from_address} · {fmtDate(r.created_at, lang)} · {tr('{n} proposte', { n: r.count })}</span>
              {r.summary && <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem' }}>{r.summary}</span>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export const EmailDraftReview: React.FC = () => {
  const { id } = useParams();
  if (!id) return <EmailDraftList />;
  return <EmailDraftOne id={id} />;
};

const EmailDraftOne: React.FC<{ id: string }> = ({ id }) => {
  const { user } = useAuth();
  const { lang } = useT();
  const navigate = useNavigate();
  const isStefano = !!(user?.name?.includes('Stefano') || user?.name?.includes('Bozzarelli'));
  const [data, setData] = useState<ServerDraft | null>(null);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [withAtt, setWithAtt] = useState(true);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [saving, setSaving] = useState(false);
  const [openOpts, setOpenOpts] = useState<SearchOption[]>([]);

  useEffect(() => {
    apiService.getEmailDraft(id).then(d => {
      setData(d);
      setDrafts((d.tasks || []).map((t: any) => newDraft({
        title: t.title || '', description: t.description || '', clientId: t.client_id || '', companyId: t.company_id || '',
        assignedTo: t.assigned_to_user_id || user?.id || '', dueDate: t.due_date || '', priority: Number(t.priority) || 1,
        ...(t.existing_todo_id ? { mode: 'existing' as const, targetId: t.existing_todo_id, updateText: joinText(t.title || '', t.description || '') } : {}),
      })));
    }).catch(() => setError(tr('Proposta non trovata')));
    (async () => {
      try { const r = await apiService.getClients(); if (r.success && r.data) setClients(r.data); } catch { /* ignore */ }
      try { const r = await apiService.getCompanies(); if (r.success && r.data) setCompanies(r.data); } catch { /* ignore */ }
      try { const r = await apiService.getUsers(); if (r.success && r.data) setUsers(r.data); } catch { /* ignore */ }
      try { setOpenOpts(openTodoOptions(await apiService.getOpenTodosForEmail())); } catch { /* ignore */ }
    })();
  }, [id, user?.id]);

  const userOptions = useMemo(() => (users.length ? users : user ? [user] : []), [users, user]);
  const setDraft = (key: string, p: Partial<Draft>) => setDrafts(ds => ds.map(d => (d.key === key ? { ...d, ...p } : d)));
  const setMode = (d: Draft, mode: 'new' | 'existing') => setDraft(d.key, mode === 'existing' && !d.updateText.trim()
    ? { mode, updateText: joinText(d.title, d.description) } : { mode });
  const chosen = drafts.filter(d => d.selected && (d.mode === 'existing' ? d.targetId && d.updateText.trim() : d.title.trim()));
  const nUpd = chosen.filter(d => d.mode === 'existing').length;
  const many = drafts.length > 1;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen.length || saving) return;
    setSaving(true); setError('');
    try {
      const created = await apiService.confirmEmailDraft(id, chosen.map(d => d.mode === 'existing' ? {
        existing_todo_id: d.targetId, update_text: d.updateText.trim(), title: d.updateText.trim().slice(0, 200),
      } : ({
        title: d.title.trim(), description: d.description, client_id: d.clientId || null, company_id: d.companyId || null,
        assigned_to_user_id: d.assignedTo || null, due_date: d.dueDate || null, priority: d.priority, category: d.category,
      })), withAtt);
      setData(x => (x ? { ...x, status: 'done', created } : x));
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || tr('Errore'));
    } finally { setSaving(false); }
  };

  const discard = async () => {
    if (!window.confirm(tr('Scartare questa proposta? Non verrà creata nessuna attività.'))) return;
    try { await apiService.discardEmailDraft(id); navigate('/email-proposte'); } catch { /* ignore */ }
  };

  if (error && !data) return <div className="pd-page fc-page ol-page ol-review todo-form-container"><div className="fc-alert fc-alert-error">{error}</div></div>;
  if (!data) return <div className="pd-page fc-page ol-page ol-review todo-form-container"><p className="fc-hint">{tr('Caricamento...')}</p></div>;

  if (data.status !== 'pending') {
    return (
      <div className="pd-page fc-page ol-page ol-review todo-form-container">
        <section className="pd-card fc-palm ol-done">
          <div className="ol-done-icon" aria-hidden>{data.status === 'done' ? '✓' : '–'}</div>
          <h2 className="ol-title">{data.status === 'done' ? doneTitle(data.created) : tr('Proposta scartata')}</h2>
          <p className="ol-done-name">{data.subject}</p>
          <div className="ol-done-list">
            {data.created.map(c => (
              <Link key={c.id} to={`/todos/${c.id}`} className="ol-done-row" style={{ textDecoration: 'none' }}>
                <span className="ol-done-name">{c.title}{c.update && <span className="ol-update-badge">{tr('+ sviluppo')}</span>}</span>
                <span className="ol-done-go">{tr('Apri in TradeFlow')} →</span>
              </Link>
            ))}
          </div>
          <Link to="/email-proposte" className="pd-btn ol-full">{tr('Altre proposte da email')}</Link>
        </section>
      </div>
    );
  }

  return (
    <div className="pd-page fc-page ol-page ol-review todo-form-container">
      <header className="pd-hero fc-hero">
        <div className="fc-hero-main">
          <span className="fc-hero-icon" aria-hidden>✉</span>
          <div className="pd-hero-main">
            <h1 className="pd-title">{tr('Rivedi le attività proposte')}</h1>
            <p className="pd-subtitle">{data.subject}</p>
          </div>
        </div>
      </header>

      <div className="ol-ai ol-ai-done">
        <div className="ol-ai-head">
          <span className="ol-ai-badge" aria-hidden>✦</span>
          <span className="ol-ai-title">{tr("Sintesi dell'IA")}</span>
        </div>
        {data.summary && <p className="ol-ai-text">{data.summary}</p>}
        <p className="ol-ai-note">{tr('Email da')}: {data.from_address}{data.sent_at ? ` · ${fmtDate(data.sent_at, lang)}` : ''}</p>
        {data.body && (
          <details className="ol-mail-body">
            <summary>{tr("Mostra il testo dell'email")}</summary>
            <pre>{data.body}</pre>
          </details>
        )}
      </div>

      <form onSubmit={submit} className="fc-stack">
        {drafts.map((d, i) => (
          <section key={d.key} className={`pd-card ${['fc-red', 'fc-spice', 'fc-sudan', 'fc-tiger', 'fc-palm'][i % 5]}${d.selected ? '' : ' ol-off'}`}>
            {many && (
              <div className="ol-draft-head">
                <label className="ol-draft-pick">
                  <input type="checkbox" checked={d.selected} onChange={e => setDraft(d.key, { selected: e.target.checked })} />
                  <span>{tr('Attività {i} di {n}', { i: i + 1, n: drafts.length })}</span>
                </label>
                <button type="button" className="ol-draft-del" title={tr('Togli')} onClick={() => setDrafts(ds => ds.filter(x => x.key !== d.key))}>×</button>
              </div>
            )}
            <EmailTargetPicker id={`x-${d.key}`} mode={d.mode} targetId={d.targetId} options={openOpts}
              onMode={m => setMode(d, m)} onTarget={v => setDraft(d.key, { targetId: v })} />
            {d.mode === 'existing' ? (
              <div className="fc-field">
                <label htmlFor={`u-${d.key}`}>{tr('Testo dello sviluppo')} *</label>
                <textarea id={`u-${d.key}`} rows={5} value={d.updateText} onChange={e => setDraft(d.key, { updateText: e.target.value })} required={d.selected} />
                <p className="fc-hint" style={{ margin: '0.3rem 0 0' }}>{tr("Viene aggiunto con la data di oggi, insieme al riferimento dell'email e agli allegati.")}</p>
              </div>
            ) : (<>
            <div className="fc-field">
              <label htmlFor={`t-${d.key}`}>{tr('Azione')} *</label>
              <textarea id={`t-${d.key}`} className="ol-title-input" rows={2} value={d.title} onChange={e => setDraft(d.key, { title: e.target.value.replace(/\n/g, ' ') })} required={d.selected} />
            </div>
            <div className="fc-field">
              <label htmlFor={`d-${d.key}`}>{tr('Descrizione')}</label>
              <textarea id={`d-${d.key}`} rows={5} value={d.description} onChange={e => setDraft(d.key, { description: e.target.value })} />
            </div>
            <div className="fc-grid">
              <div className="fc-field">
                <label htmlFor={`c-${d.key}`}>{tr('Cliente')}</label>
                <SearchSelect id={`c-${d.key}`} value={d.clientId} onChange={v => setDraft(d.key, { clientId: v })} options={clients}
                  emptyLabel={tr('Seleziona cliente...')} placeholder={tr('Cerca cliente...')} />
              </div>
              <div className="fc-field">
                <label htmlFor={`f-${d.key}`}>{tr('Fornitore')}</label>
                <SearchSelect id={`f-${d.key}`} value={d.companyId} onChange={v => setDraft(d.key, { companyId: v })} options={companies}
                  emptyLabel={tr('Seleziona fornitore...')} placeholder={tr('Cerca fornitore...')} />
              </div>
            </div>
            <div className="fc-grid">
              <div className="fc-field">
                <label htmlFor={`a-${d.key}`}>{tr('Assegnata a')} *</label>
                <select id={`a-${d.key}`} value={d.assignedTo} onChange={e => setDraft(d.key, { assignedTo: e.target.value })} required={d.selected}>
                  {!d.assignedTo && <option value="">{tr('Seleziona utente...')}</option>}
                  {userOptions.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
              <div className="fc-field">
                <label htmlFor={`s-${d.key}`}>{tr('Scadenza')}</label>
                <input id={`s-${d.key}`} type="date" value={d.dueDate} onChange={e => setDraft(d.key, { dueDate: e.target.value })} />
              </div>
            </div>
            <div className="fc-grid">
              <div className="fc-field">
                <label>{tr('Priorità')}</label>
                <div className="priority-star-selector">
                  {[1, 2, 3].map(n => (
                    <span key={n} className={`priority-star${n <= d.priority ? ' active' : ''}`} onClick={() => setDraft(d.key, { priority: n })}
                      title={n === 1 ? tr('Bassa') : n === 2 ? tr('Media') : tr('Alta')}>
                      {n <= d.priority ? '★' : '☆'}
                    </span>
                  ))}
                </div>
              </div>
              <div className="fc-field">
                <label htmlFor={`k-${d.key}`}>{tr('Categoria')}</label>
                <select id={`k-${d.key}`} value={d.category} onChange={e => setDraft(d.key, { category: e.target.value })}>
                  <option value="work">{tr('Lavoro')}</option>
                  <option value="personal">{tr('Personale')}</option>
                  {isStefano && <option value="architectural_lines">{tr('Linee architettoniche')}</option>}
                </select>
              </div>
            </div>
            </>)}
          </section>
        ))}

        <button type="button" className="pd-btn ol-full ol-add" onClick={() => setDrafts(ds => [...ds, newDraft({ assignedTo: user?.id || '' })])}>
          + {tr("Aggiungi un'altra attività")}
        </button>

        {data.attachments.length > 0 && (
          <section className="pd-card fc-aqua">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>⎘</span>{tr('Allegati')}</h3>
            <label className="ol-check">
              <input type="checkbox" checked={withAtt} onChange={e => setWithAtt(e.target.checked)} />
              <span className="ol-att-name">{tr("Allega i file dell'email a ogni attività")}</span>
            </label>
            {data.attachments.map(a => (
              <div key={a.key} className="ol-check" style={{ cursor: 'default' }}>
                <span aria-hidden>📎</span>
                <span className="ol-att-name">{a.name}</span>
                <span className="ol-att-size">{fmtSize(a.size)}</span>
              </div>
            ))}
          </section>
        )}

        {error && <div className="fc-alert fc-alert-error">{error}</div>}

        <div className="ol-actions ol-review-actions">
          <button type="button" className="pd-btn" onClick={discard} disabled={saving}>{tr('Scarta')}</button>
          <button type="submit" className="pd-btn pd-btn-primary" disabled={saving || !chosen.length}>
            {saving ? tr('Creazione...') : saveLabel(chosen.length - nUpd, nUpd)}
          </button>
        </div>
      </form>
    </div>
  );
};

export default EmailDraftReview;
