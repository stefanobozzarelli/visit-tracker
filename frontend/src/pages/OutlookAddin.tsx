import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, Company, User } from '../types';
import { SearchSelect } from '../components/SearchSelect';
import { tr } from '../i18n';
import {
  loadOffice, readCurrentMail, onMailChanged, mailAsEml, attachmentFile, openOutside, cleanSubject, MailInfo,
} from '../utils/officeMail';
import '../styles/ProjectDetail.css';
import '../styles/restyle/FormChrome.css';
import '../styles/TodoForm.css';
import '../styles/restyle/OutlookAddin.css';

/**
 * "Crea attività" panel of the Outlook add-in (public/outlook-addin/manifest.xml points here).
 * Reads the open email and fills a new Attività with it; opened outside Outlook it shows
 * how to install the button.
 */

// Free mail providers: their domain says nothing about the client
const FREE_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.it', 'live.com', 'live.it', 'msn.com',
  'yahoo.com', 'yahoo.it', 'icloud.com', 'me.com', 'mac.com', 'libero.it', 'virgilio.it', 'tiscali.it', 'alice.it',
  'qq.com', 'foxmail.com', '163.com', '126.com', 'sina.com', 'yeah.net', 'naver.com', 'daum.net', 'hanmail.net',
]);
const domainOf = (email: string) => (email.split('@')[1] || '').toLowerCase().trim();

/** Client of the sender: same contact email first, then same company domain (only if one client has it). */
const matchClient = (clients: Client[], email: string): string => {
  const e = (email || '').toLowerCase().trim();
  if (!e) return '';
  const exact = clients.find(c => (c.contacts || []).some(ct => (ct.email || '').toLowerCase().trim() === e));
  if (exact) return exact.id;
  const d = domainOf(e);
  if (!d || FREE_DOMAINS.has(d)) return '';
  const byDomain = clients.filter(c => (c.contacts || []).some(ct => domainOf(ct.email || '') === d));
  return byDomain.length === 1 ? byDomain[0].id : '';
};

const pad = (n: number) => String(n).padStart(2, '0');
const fmtDate = (d: Date | null) =>
  d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}` : '';

const MAX_BODY = 4000;
const buildDescription = (m: MailInfo) => {
  const from = m.fromName && m.fromEmail ? `${m.fromName} <${m.fromEmail}>` : (m.fromName || m.fromEmail);
  const head = [
    from && `${tr('Email da')}: ${from}`,
    m.received && `${tr('Ricevuta il')}: ${fmtDate(m.received)}`,
    m.subject && `${tr('Oggetto')}: ${m.subject}`,
  ].filter(Boolean).join('\n');
  let body = (m.body || '').replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (body.length > MAX_BODY) body = body.slice(0, MAX_BODY).trimEnd() + '\n…';
  return body ? `${head}\n\n${body}` : head;
};

const fmtSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export const OutlookAddin: React.FC = () => {
  const { user, login } = useAuth();
  const isStefano = !!(user?.name?.includes('Stefano') || user?.name?.includes('Bozzarelli'));

  // Office: undefined = loading, null = not inside Outlook
  const [office, setOffice] = useState<any | null | undefined>(undefined);
  const [mail, setMail] = useState<MailInfo | null>(null);

  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const clientsRef = useRef<Client[]>([]);
  clientsRef.current = clients;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState(1);
  const [category, setCategory] = useState('work');
  const [withEml, setWithEml] = useState(true);
  const [attIds, setAttIds] = useState<Set<string>>(new Set());

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ id: string; title: string; warn?: string } | null>(null);

  // inline login
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  useEffect(() => { document.title = `${tr('Crea attività')} · TradeFlow`; }, []);

  const fillFromMail = useCallback((m: MailInfo | null, list: Client[]) => {
    setMail(m);
    setCreated(null);
    setError('');
    if (!m) return;
    setTitle(cleanSubject(m.subject) || m.subject);
    setDescription(buildDescription(m));
    setClientId(matchClient(list, m.fromEmail));
    setCompanyId('');
    setDueDate('');
    setPriority(1);
    setWithEml(true);
    setAttIds(new Set(m.attachments.map(a => a.id)));
  }, []);

  // Office.js
  useEffect(() => { loadOffice().then(setOffice); }, []);

  // Lists (after login)
  useEffect(() => {
    if (!user) return;
    setAssignedTo(prev => prev || user.id);
    (async () => {
      try { const r = await apiService.getClients(); if (r.success && r.data) setClients(r.data); } catch { /* ignore */ }
      try { const r = await apiService.getCompanies(); if (r.success && r.data) setCompanies(r.data); } catch { /* ignore */ }
      try { const r = await apiService.getUsers(); if (r.success && r.data) setUsers(r.data); } catch { /* ignore */ }
    })();
  }, [user]);

  // Read the email when Office and the clients are there (the client is guessed from the sender)
  const haveClients = clients.length > 0;
  useEffect(() => {
    if (!office || !user) return;
    readCurrentMail(office).then(m => fillFromMail(m, clientsRef.current));
  }, [office, user, haveClients, fillFromMail]);

  // Pinned panel: another email opened
  useEffect(() => {
    if (!office) return;
    onMailChanged(office, () => readCurrentMail(office).then(m => fillFromMail(m, clientsRef.current)));
  }, [office, fillFromMail]);

  const userOptions = useMemo(() => (users.length ? users : user ? [user] : []), [users, user]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError('');
    try { await login(email, password); } catch { setLoginError(tr('Email o password non validi')); } finally { setLoginLoading(false); }
  };

  const toggleAtt = (id: string) => setAttIds(prev => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !assignedTo) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiService.createTodo(
        title.trim(), clientId, companyId, assignedTo, dueDate || undefined,
        undefined, undefined, undefined, undefined, priority, undefined, category, description.trim() || undefined,
      );
      const todoId = res?.data?.id;
      if (!res?.success || !todoId) throw new Error('create failed');

      // Attachments: the email itself (.eml) and the chosen files
      let failed = 0;
      if (office && mail) {
        const files: (File | null)[] = [];
        if (withEml && mail.canSaveEml) files.push(await mailAsEml(office, cleanSubject(mail.subject) || mail.subject));
        if (mail.canReadAttachments) {
          for (const a of mail.attachments.filter(x => attIds.has(x.id))) files.push(await attachmentFile(office, a));
        }
        for (const f of files) {
          if (!f) { failed++; continue; }
          try { await apiService.uploadTodoAttachment(todoId, f); } catch { failed++; }
        }
      }
      setCreated({
        id: todoId,
        title: title.trim(),
        warn: failed ? tr('{n} allegati non sono stati salvati', { n: failed }) : undefined,
      });
    } catch {
      setError(tr("Errore nella creazione dell'attività"));
    } finally {
      setSaving(false);
    }
  };

  // ---------- Render ----------
  if (!user) {
    return (
      <div className="pd-page fc-page ol-page todo-form-container">
        <form className="pd-card fc-red ol-login" onSubmit={handleLogin}>
          <h1 className="ol-title">{tr('TradeFlow per Outlook')}</h1>
          <p className="fc-hint">{tr('Accedi una volta per creare attività dalle email.')}</p>
          {loginError && <div className="fc-alert fc-alert-error">{loginError}</div>}
          <div className="fc-field">
            <label htmlFor="ol-email">Email</label>
            <input id="ol-email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username" />
          </div>
          <div className="fc-field">
            <label htmlFor="ol-pass">Password</label>
            <input id="ol-pass" type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" />
          </div>
          <button type="submit" className="pd-btn pd-btn-primary ol-full" disabled={loginLoading}>
            {loginLoading ? tr('Accesso in corso...') : tr('Accedi')}
          </button>
        </form>
      </div>
    );
  }

  if (office === undefined) {
    return <div className="pd-page fc-page ol-page todo-form-container"><p className="fc-hint">{tr('Caricamento...')}</p></div>;
  }

  // Opened in a normal browser: how to install the button in Outlook
  if (office === null) {
    return (
      <div className="pd-page fc-page ol-page ol-guide todo-form-container">
        <header className="pd-hero fc-hero">
          <div className="fc-hero-main">
            <span className="fc-hero-icon" aria-hidden>✉</span>
            <div className="pd-hero-main">
              <h1 className="pd-title">{tr('Pulsante Outlook')}</h1>
              <p className="pd-subtitle">{tr("Crea un'attività da un'email senza uscire da Outlook")}</p>
            </div>
          </div>
        </header>
        <section className="pd-card fc-red">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Come installarlo (una volta sola)')}</h3>
          <ol className="ol-steps">
            <li>
              {tr('Scarica il file del pulsante:')}{' '}
              <a className="pd-btn pd-btn-primary pd-btn-sm" href="/outlook-addin/manifest.xml" download="tradeflow-outlook.xml">{tr('Scarica file')}</a>
            </li>
            <li>
              {tr('Apri Outlook sul web (outlook.office.com) con il tuo account, poi apri questo indirizzo:')}{' '}
              <a href="https://aka.ms/olksideload" target="_blank" rel="noreferrer">aka.ms/olksideload</a>
            </li>
            <li>{tr('Nella finestra dei componenti aggiuntivi scegli "I miei componenti aggiuntivi", poi in fondo "Aggiungi un componente aggiuntivo personalizzato" → "Aggiungi da file" e scegli il file scaricato.')}</li>
            <li>{tr('Apri un\'email: in alto trovi il pulsante "Crea attività" (oppure nel menu "…" → App). Con lo stesso account compare anche in Outlook per Mac e su iPhone.')}</li>
            <li>{tr('La prima volta il pannello chiede email e password di TradeFlow.')}</li>
          </ol>
          <p className="fc-hint">{tr('Serve un account Microsoft (Microsoft 365 o Outlook.com): con account Gmail o IMAP aggiunti a Outlook i componenti aggiuntivi non sono disponibili.')}</p>
        </section>
      </div>
    );
  }

  if (created) {
    return (
      <div className="pd-page fc-page ol-page todo-form-container">
        <section className="pd-card fc-palm ol-done">
          <div className="ol-done-icon" aria-hidden>✓</div>
          <h2 className="ol-title">{tr('Attività creata')}</h2>
          <p className="ol-done-name">{created.title}</p>
          {created.warn && <div className="fc-alert fc-alert-error">{created.warn}</div>}
          <button type="button" className="pd-btn pd-btn-primary ol-full"
            onClick={() => openOutside(office, `${window.location.origin}/todos/${created.id}`)}>
            {tr('Apri in TradeFlow')}
          </button>
          <button type="button" className="pd-btn ol-full" onClick={() => fillFromMail(mail, clients)}>
            {tr("Crea un'altra attività da questa email")}
          </button>
        </section>
      </div>
    );
  }

  if (!mail) {
    return <div className="pd-page fc-page ol-page todo-form-container"><p className="fc-hint">{tr("Apri un'email per creare un'attività.")}</p></div>;
  }

  const showAtts = mail.canReadAttachments && mail.attachments.length > 0;

  return (
    <div className="pd-page fc-page ol-page todo-form-container">
      <div className="ol-head">
        <span className="pd-chip pd-chip-code">{tr('Nuova attività')}</span>
        <span className="ol-from" title={mail.fromEmail}>{tr('da')} {mail.fromName || mail.fromEmail}</span>
      </div>
      {error && <div className="fc-alert fc-alert-error">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="fc-stack">
          <section className="pd-card fc-red">
            <div className="fc-field">
              <label htmlFor="ol-title">{tr('Azione')} *</label>
              <input id="ol-title" type="text" value={title} onChange={e => setTitle(e.target.value)} required placeholder={tr("Descrivi l'azione...")} />
            </div>
            <div className="fc-field">
              <label htmlFor="ol-desc">{tr('Descrizione')}</label>
              <textarea id="ol-desc" rows={6} value={description} onChange={e => setDescription(e.target.value)} />
            </div>
          </section>

          <section className="pd-card fc-spice">
            <div className="fc-field">
              <label htmlFor="ol-client">{tr('Cliente')}</label>
              <SearchSelect id="ol-client" value={clientId} onChange={setClientId} options={clients}
                emptyLabel={tr('Seleziona cliente...')} placeholder={tr('Cerca cliente...')} />
            </div>
            <div className="fc-field">
              <label htmlFor="ol-company">{tr('Fornitore')}</label>
              <SearchSelect id="ol-company" value={companyId} onChange={setCompanyId} options={companies}
                emptyLabel={tr('Seleziona fornitore...')} placeholder={tr('Cerca fornitore...')} />
            </div>
            <div className="fc-field">
              <label htmlFor="ol-assigned">{tr('Assegnata a')} *</label>
              <select id="ol-assigned" value={assignedTo} onChange={e => setAssignedTo(e.target.value)} required>
                {userOptions.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div className="fc-field">
              <label htmlFor="ol-due">{tr('Scadenza')}</label>
              <input id="ol-due" type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </div>
          </section>

          <section className="pd-card fc-sudan">
            <div className="fc-field">
              <label>{tr('Priorità')}</label>
              <div className="priority-star-selector">
                {[1, 2, 3].map(n => (
                  <span key={n} className={`priority-star${n <= priority ? ' active' : ''}`} onClick={() => setPriority(n)}
                    title={n === 1 ? tr('Bassa') : n === 2 ? tr('Media') : tr('Alta')}>
                    {n <= priority ? '★' : '☆'}
                  </span>
                ))}
                <span className="priority-label">{priority === 3 ? tr('Alta') : priority === 2 ? tr('Media') : tr('Bassa')}</span>
              </div>
            </div>
            <div className="fc-field">
              <label htmlFor="ol-cat">{tr('Categoria')}</label>
              <select id="ol-cat" value={category} onChange={e => setCategory(e.target.value)}>
                <option value="work">{tr('Lavoro')}</option>
                <option value="personal">{tr('Personale')}</option>
                {isStefano && <option value="architectural_lines">{tr('Linee architettoniche')}</option>}
              </select>
            </div>
          </section>

          {(mail.canSaveEml || showAtts) && (
            <section className="pd-card fc-aqua">
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>⎘</span>{tr('Allegati')}</h3>
              {mail.canSaveEml && (
                <label className="ol-check">
                  <input type="checkbox" checked={withEml} onChange={e => setWithEml(e.target.checked)} />
                  <span className="ol-att-name">{tr("Allega l'email originale")}</span>
                </label>
              )}
              {showAtts && mail.attachments.map(a => (
                <label key={a.id} className="ol-check">
                  <input type="checkbox" checked={attIds.has(a.id)} onChange={() => toggleAtt(a.id)} />
                  <span className="ol-att-name">{a.name}</span>
                  <span className="ol-att-size">{fmtSize(a.size)}</span>
                </label>
              ))}
            </section>
          )}
        </div>

        <div className="ol-actions">
          <button type="submit" className="pd-btn pd-btn-primary ol-full" disabled={saving || !title.trim() || !assignedTo}>
            {saving ? tr('Creazione...') : tr('Crea attività')}
          </button>
        </div>
      </form>
    </div>
  );
};

export default OutlookAddin;
