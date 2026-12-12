import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, Company, User } from '../types';
import { SearchSelect } from '../components/SearchSelect';
import { EmailTargetPicker, OpenTodoRow, openTodoOptions, saveLabel, doneTitle } from '../components/EmailTargetPicker';
import { tr, useT } from '../i18n';
import {
  loadOffice, loadOfficeDialog, canOpenBigWindow, readCurrentMail, onMailChanged, mailAsEml, attachmentFile, openOutside, cleanSubject, MailInfo,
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
const fromLine = (m: MailInfo) => (m.fromName && m.fromEmail ? `${m.fromName} <${m.fromEmail}>` : (m.fromName || m.fromEmail));
/** "Email da / Ricevuta il / Oggetto" lines: where the Attività comes from */
const mailHeader = (m: MailInfo) => [
  fromLine(m) && `${tr('Email da')}: ${fromLine(m)}`,
  m.received && `${tr('Ricevuta il')}: ${fmtDate(m.received)}`,
  m.subject && `${tr('Oggetto')}: ${m.subject}`,
].filter(Boolean).join('\n');
const buildDescription = (m: MailInfo) => {
  const head = mailHeader(m);
  let body = (m.body || '').replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (body.length > MAX_BODY) body = body.slice(0, MAX_BODY).trimEnd() + '\n…';
  return body ? `${head}\n\n${body}` : head;
};

type Draft = {
  key: string; selected: boolean; title: string; description: string; clientId: string; companyId: string;
  assignedTo: string; dueDate: string; priority: number; category: string;
  // 'existing': the email is added as a sviluppo of the open Da Fare targetId
  mode: 'new' | 'existing'; targetId: string; updateText: string;
};
let draftSeq = 0;
const newDraft = (d: Partial<Draft>): Draft => ({
  key: `d${++draftSeq}`, selected: true, title: '', description: '', clientId: '', companyId: '',
  assignedTo: '', dueDate: '', priority: 1, category: 'work', mode: 'new', targetId: '', updateText: '', ...d,
});
const joinText = (title: string, description: string) => [title.trim(), description.trim()].filter(Boolean).join('\n');
/** Ready to save: a new Da Fare needs title and assignee, a sviluppo needs the Da Fare and its text */
const isReady = (d: Draft) => d.selected && (d.mode === 'existing' ? !!d.targetId && !!d.updateText.trim() : !!d.title.trim() && !!d.assignedTo);
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// The same page opened by the panel in a big window ("Ingrandisci"): it has no email of its own,
// the panel sends it the email and the drafts, and gets back the drafts to create.
const IS_DIALOG = (() => { try { return new URLSearchParams(window.location.search).get('dialog') === '1'; } catch { return false; } })();
const DIALOG_BODY_MAX = 8000;

const fmtSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export const OutlookAddin: React.FC = () => {
  const { user, login } = useAuth();
  const { lang } = useT();
  const isStefano = !!(user?.name?.includes('Stefano') || user?.name?.includes('Bozzarelli'));

  // Office: undefined = loading, null = not inside Outlook
  const [office, setOffice] = useState<any | null | undefined>(undefined);
  const [mail, setMail] = useState<MailInfo | null>(null);

  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const clientsRef = useRef<Client[]>([]);
  clientsRef.current = clients;

  // Proposed Attività (one from the email; the AI may replace it with one or more)
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [summary, setSummary] = useState('');
  const [ai, setAi] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const aiRun = useRef(0);

  const [withEml, setWithEml] = useState(true);
  const [attIds, setAttIds] = useState<Set<string>>(new Set());

  const [saving, setSaving] = useState(false);
  const [inboundAddr, setInboundAddr] = useState<string | null>(null);
  // Guide page (outside Outlook): show the address for forwarded emails, if configured
  useEffect(() => {
    if (office !== null || !user) return;
    apiService.getInboundEmailInfo().then(r => setInboundAddr(r.address)).catch(() => setInboundAddr(null));
  }, [office, user]);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ items: { id: string; title: string; update?: boolean }[]; warn?: string } | null>(null);
  const [openRows, setOpenRows] = useState<OpenTodoRow[]>([]);
  const openOpts = useMemo(() => openTodoOptions(openRows), [openRows]);

  // inline login
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  useEffect(() => { document.title = `${tr('Crea attività')} · TradeFlow`; }, []);

  const me = user?.id || '';

  /** The AI reads the email: summary + the Attività to create (falls back to the plain draft). */
  const runAi = useCallback(async (m: MailInfo) => {
    const run = ++aiRun.current;
    setAi('loading');
    try {
      const r = await apiService.suggestTasksFromEmail({
        subject: m.subject, from: fromLine(m), received: fmtDate(m.received), body: m.body, lang,
      });
      if (run !== aiRun.current) return;
      setSummary(r.summary || '');
      if (r.tasks.length) {
        const ref = mailHeader(m);
        const guess = matchClient(clientsRef.current, m.fromEmail);
        setDrafts(r.tasks.map(t => newDraft({
          title: t.title,
          description: [t.description, ref].filter(Boolean).join('\n\n'),
          clientId: t.client_id || guess,
          companyId: t.company_id || '',
          assignedTo: t.assigned_to_user_id || me,
          dueDate: t.due_date || '',
          priority: t.priority || 1,
          ...(t.existing_todo_id ? { mode: 'existing' as const, targetId: t.existing_todo_id, updateText: joinText(t.title, t.description) } : {}),
        })));
      }
      setAi('done');
    } catch {
      if (run === aiRun.current) setAi('error');
    }
  }, [lang, me]);

  const runAiRef = useRef(runAi);
  runAiRef.current = runAi;

  const fillFromMail = useCallback((m: MailInfo | null, list: Client[], withAi = true) => {
    setMail(m);
    setCreated(null);
    setError('');
    setSummary('');
    aiRun.current++;
    setAi('idle');
    if (!m) { setDrafts([]); return; }
    setDrafts([newDraft({
      title: cleanSubject(m.subject) || m.subject,
      description: buildDescription(m),
      clientId: matchClient(list, m.fromEmail),
      assignedTo: me,
    })]);
    setWithEml(true);
    setAttIds(new Set(m.attachments.map(a => a.id)));
    if (withAi) runAi(m);
  }, [me, runAi]);

  // Office.js (panel), or the big window waiting for the panel's data
  useEffect(() => {
    if (!IS_DIALOG) { loadOffice().then(setOffice); return; }
    loadOfficeDialog().then(O => {
      setOffice(O);
      if (!O) return;
      O.context.ui.addHandlerAsync(O.EventType.DialogParentMessageReceived, (arg: any) => {
        let msg: any = null;
        try { msg = JSON.parse(arg.message); } catch { return; }
        if (msg?.type !== 'state') return;
        const m: MailInfo = { ...msg.mail, received: msg.mail.received ? new Date(msg.mail.received) : null };
        setMail(m);
        setDrafts(msg.drafts || []);
        setSummary(msg.summary || '');
        setWithEml(!!msg.withEml);
        setAttIds(new Set(msg.attIds || []));
        if (msg.ai === 'loading') runAiRef.current(m); else setAi(msg.ai || 'idle');
      });
      O.context.ui.messageParent(JSON.stringify({ type: 'ready' }));
    });
  }, []);

  // Lists (after login)
  useEffect(() => {
    if (!user) return;
    (async () => {
      try { const r = await apiService.getClients(); if (r.success && r.data) setClients(r.data); } catch { /* ignore */ }
      try { const r = await apiService.getCompanies(); if (r.success && r.data) setCompanies(r.data); } catch { /* ignore */ }
      try { const r = await apiService.getUsers(); if (r.success && r.data) setUsers(r.data); } catch { /* ignore */ }
      try { setOpenRows(await apiService.getOpenTodosForEmail()); } catch { /* ignore */ }
    })();
  }, [user]);

  // Read the email once Office and the user are there
  useEffect(() => {
    if (!office || !me || IS_DIALOG) return;
    readCurrentMail(office).then(m => fillFromMail(m, clientsRef.current));
  }, [office, me]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Clients arrived after the email: guess the client of drafts still without one
  const haveClients = clients.length > 0;
  useEffect(() => {
    if (!haveClients || !mail) return;
    const guess = matchClient(clients, mail.fromEmail);
    if (guess) setDrafts(ds => ds.map(d => (d.clientId ? d : { ...d, clientId: guess })));
  }, [haveClients]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Pinned panel: another email opened
  const fillRef = useRef(fillFromMail);
  fillRef.current = fillFromMail;
  useEffect(() => {
    if (!office || IS_DIALOG) return;
    onMailChanged(office, () => readCurrentMail(office).then(m => fillRef.current(m, clientsRef.current)));
  }, [office]);

  const userOptions = useMemo(() => (users.length ? users : user ? [user] : []), [users, user]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError('');
    try { await login(email, password); } catch { setLoginError(tr('Email o password non validi')); } finally { setLoginLoading(false); }
  };

  const setDraft = (key: string, patch: Partial<Draft>) => setDrafts(ds => ds.map(d => (d.key === key ? { ...d, ...patch } : d)));
  const removeDraft = (key: string) => setDrafts(ds => ds.filter(d => d.key !== key));
  const addDraft = () => setDrafts(ds => [...ds, newDraft({
    clientId: ds[0]?.clientId || '', assignedTo: me,
    description: mail ? mailHeader(mail) : '',
  })]);

  const toggleAtt = (id: string) => setAttIds(prev => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const setMode = (d: Draft, mode: 'new' | 'existing') => setDraft(d.key, mode === 'existing' && !d.updateText.trim()
    ? { mode, updateText: joinText(d.title, d.description.replace(mail ? mailHeader(mail) : '\u0000', '')) } : { mode });
  const chosen = drafts.filter(isReady);
  const nUpd = chosen.filter(d => d.mode === 'existing').length;

  /** Creates the chosen Attività, each with the files of the email. */
  const createAll = async (list: Draft[], eml: boolean, ids: Set<string>) => {
    if (!list.length) return;
    setSaving(true);
    setError('');
    const done: { id: string; title: string; update?: boolean }[] = [];
    let failed = 0;
    try {
      // Files of the email, read once and attached to every Attività created
      const files: File[] = [];
      const m = mailRef.current;
      if (office && m && !IS_DIALOG) {
        if (eml && m.canSaveEml) {
          const f = await mailAsEml(office, cleanSubject(m.subject) || m.subject);
          if (f) files.push(f); else failed++;
        }
        if (m.canReadAttachments) {
          for (const a of m.attachments.filter(x => ids.has(x.id))) {
            const f = await attachmentFile(office, a);
            if (f) files.push(f); else failed++;
          }
        }
      }
      // The email itself, so every Attività keeps a link to it
      let sourceEmailId: string | undefined;
      if (m) {
        try {
          sourceEmailId = await apiService.saveSourceEmail({
            subject: m.subject, from_address: fromLine(m), sent_at: m.received ? m.received.toISOString() : '',
            body: m.body, web_link: m.webLink || '',
          });
        } catch { /* the tasks are still created, without the link */ }
      }
      for (const d of list) {
        if (d.mode === 'existing') {
          // The email as a sviluppo of an open Da Fare, with the same files
          const text = [d.updateText.trim(), m ? mailHeader(m) : ''].filter(Boolean).join('\n\n');
          const r = await apiService.addTodoUpdate(d.targetId, { date: todayStr(), text });
          if (!r?.success) throw new Error('update failed');
          done.push({ id: d.targetId, title: openRows.find(o => o.id === d.targetId)?.title || tr('Da Fare'), update: true });
          for (const f of files) {
            try { await apiService.uploadTodoAttachment(d.targetId, f); } catch { failed++; }
          }
          continue;
        }
        const res = await apiService.createTodo(
          d.title.trim(), d.clientId, d.companyId, d.assignedTo, d.dueDate || undefined,
          undefined, undefined, undefined, undefined, d.priority, undefined, d.category, d.description.trim() || undefined,
          sourceEmailId,
        );
        const todoId = res?.data?.id;
        if (!res?.success || !todoId) throw new Error('create failed');
        done.push({ id: todoId, title: d.title.trim() });
        for (const f of files) {
          try { await apiService.uploadTodoAttachment(todoId, f); } catch { failed++; }
        }
      }
      setCreated({ items: done, warn: failed ? tr('{n} allegati non sono stati salvati', { n: failed }) : undefined });
    } catch {
      if (done.length) setCreated({ items: done, warn: tr("Errore nella creazione dell'attività") });
      else setError(tr("Errore nella creazione dell'attività"));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen.length) return;
    if (IS_DIALOG && office) {
      // The panel creates them (it can read the email's files): send back what was decided here
      setSaving(true);
      office.context.ui.messageParent(JSON.stringify({ type: 'submit', drafts, withEml, attIds: [...attIds] }));
      return;
    }
    await createAll(chosen, withEml, attIds);
  };

  // ---------- Big window ("Ingrandisci") ----------
  const mailRef = useRef<MailInfo | null>(null);
  mailRef.current = mail;
  const stateRef = useRef({ drafts, summary, ai, withEml, attIds });
  stateRef.current = { drafts, summary, ai, withEml, attIds };
  const createRef = useRef(createAll);
  createRef.current = createAll;
  const dialogRef = useRef<any>(null);
  const [bigOpen, setBigOpen] = useState(false);
  const canBig = !IS_DIALOG && !!office && canOpenBigWindow(office);

  const openBig = () => {
    if (!office || !mail) return;
    office.context.ui.displayDialogAsync(`${window.location.origin}/outlook?dialog=1`, { height: 85, width: 60 }, (r: any) => {
      if (r.status !== 'succeeded') { setError(tr('Non riesco ad aprire la finestra grande')); return; }
      const dlg = r.value;
      dialogRef.current = dlg;
      setBigOpen(true);
      dlg.addEventHandler(office.EventType.DialogMessageReceived, (arg: any) => {
        let msg: any = null;
        try { msg = JSON.parse(arg.message); } catch { return; }
        if (msg?.type === 'ready') {
          const m = mailRef.current;
          const st = stateRef.current;
          if (!m) return;
          dlg.messageChild(JSON.stringify({
            type: 'state',
            mail: { ...m, body: (m.body || '').slice(0, DIALOG_BODY_MAX) },
            drafts: st.drafts, summary: st.summary, ai: st.ai, withEml: st.withEml, attIds: [...st.attIds],
          }));
        } else if (msg?.type === 'submit') {
          dlg.close(); dialogRef.current = null; setBigOpen(false);
          const list: Draft[] = msg.drafts || [];
          const ids = new Set<string>(msg.attIds || []);
          setDrafts(list); setWithEml(!!msg.withEml); setAttIds(ids);
          createRef.current(list.filter(isReady), !!msg.withEml, ids);
        } else if (msg?.type === 'close') {
          dlg.close(); dialogRef.current = null; setBigOpen(false);
        }
      });
      // Closed with the window's own X
      dlg.addEventHandler(office.EventType.DialogEventReceived, () => { dialogRef.current = null; setBigOpen(false); });
    });
  };
  const closeBig = () => {
    try { dialogRef.current?.close(); } catch { /* already closed */ }
    dialogRef.current = null;
    setBigOpen(false);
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

  if (office === null && IS_DIALOG) {
    return <div className="pd-page fc-page ol-page todo-form-container"><p className="fc-hint">{tr("Apri un'email per creare un'attività.")}</p></div>;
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
        {inboundAddr && (
          <section className="pd-card fc-spice">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>➜</span>{tr('Da Gmail o da altri account: inoltra l\'email')}</h3>
            <p className="ol-forward-addr">
              <a href={`mailto:${inboundAddr}`}>{inboundAddr}</a>
              <button type="button" className="pd-btn pd-btn-sm" onClick={() => navigator.clipboard?.writeText(inboundAddr)}>{tr('Copia')}</button>
            </p>
            <ol className="ol-steps">
              <li>{tr('Da qualsiasi casella (Gmail, Microsoft, altre) inoltra l\'email a questo indirizzo. Sopra il messaggio puoi scrivere una nota, per esempio "mandare offerta entro venerdì".')}</li>
              <li>{tr("L'IA legge l'email, prepara le attività con gli allegati e ti manda un'email con \"Rivedi e crea\".")}</li>
            </ol>
            <p className="fc-hint">{tr("È il tuo indirizzo personale: le proposte arrivano a te anche se inoltri da una casella condivisa. Funziona solo da indirizzi collegati a TradeFlow, le altre email vengono ignorate.")}</p>
          </section>
        )}
      </div>
    );
  }

  if (created) {
    return (
      <div className="pd-page fc-page ol-page todo-form-container">
        <section className="pd-card fc-palm ol-done">
          <div className="ol-done-icon" aria-hidden>✓</div>
          <h2 className="ol-title">{doneTitle(created.items)}</h2>
          {created.warn && <div className="fc-alert fc-alert-error">{created.warn}</div>}
          <div className="ol-done-list">
            {created.items.map((it, i) => (
              <button key={`${it.id}-${i}`} type="button" className="ol-done-row"
                onClick={() => openOutside(office, `${window.location.origin}/todos/${it.id}`)}>
                <span className="ol-done-name">{it.title}{it.update && <span className="ol-update-badge">{tr('+ sviluppo')}</span>}</span>
                <span className="ol-done-go">{tr('Apri in TradeFlow')} →</span>
              </button>
            ))}
          </div>
          <button type="button" className="pd-btn ol-full" onClick={() => fillFromMail(mail, clients)}>
            {tr("Crea un'altra attività da questa email")}
          </button>
        </section>
      </div>
    );
  }

  if (!mail && IS_DIALOG) {
    return <div className="pd-page fc-page ol-page todo-form-container"><p className="fc-hint">{tr('Caricamento...')}</p></div>;
  }

  if (!mail) {
    return <div className="pd-page fc-page ol-page todo-form-container"><p className="fc-hint">{tr("Apri un'email per creare un'attività.")}</p></div>;
  }

  const showAtts = mail.canReadAttachments && mail.attachments.length > 0;
  const many = drafts.length > 1;

  return (
    <div className={`pd-page fc-page ol-page todo-form-container${IS_DIALOG ? ' ol-dialog' : ''}`}>
      <div className="ol-head">
        <span className="pd-chip pd-chip-code ol-chip">{tr('Nuova attività')}</span>
        <span className="ol-from" title={mail.fromEmail}>{tr('da')} {mail.fromName || mail.fromEmail}</span>
        {canBig && (
          <button type="button" className="ol-big" onClick={openBig} title={tr('Apri il modulo in una finestra grande')}>
            <span aria-hidden>⤢</span><span className="ol-big-label">{tr('Ingrandisci')}</span>
          </button>
        )}
      </div>
      {bigOpen && (
        <div className="ol-big-note">
          <p>{tr('Il modulo è aperto nella finestra grande.')}</p>
          <button type="button" className="pd-btn pd-btn-sm" onClick={closeBig}>{tr('Continua qui')}</button>
        </div>
      )}
      {error && <div className="fc-alert fc-alert-error">{error}</div>}

      {/* What the AI understood */}
      <section className={`ol-ai ol-ai-${ai}`}>
        <div className="ol-ai-head">
          <span className="ol-ai-badge" aria-hidden>✦</span>
          <span className="ol-ai-title">{tr("Sintesi dell'IA")}</span>
          {(ai === 'done' || ai === 'error') && (
            <button type="button" className="ol-ai-retry" onClick={() => runAi(mail)}>{tr('Rileggi')}</button>
          )}
        </div>
        {ai === 'loading' && <p className="ol-ai-text ol-ai-wait"><span className="ol-dots" aria-hidden />{tr("L'IA sta leggendo l'email e prepara le attività…")}</p>}
        {ai === 'done' && <p className="ol-ai-text">{summary || tr('Nessuna sintesi')}</p>}
        {ai === 'done' && drafts.length > 1 && <p className="ol-ai-note">{tr('Proposte {n} attività: togli la spunta a quelle che non servono.', { n: drafts.length })}</p>}
        {ai === 'error' && <p className="ol-ai-text">{tr("L'IA non ha risposto: il modulo è compilato con il testo dell'email.")}</p>}
      </section>

      <form onSubmit={handleSubmit}>
        <div className="fc-stack">
          {drafts.map((d, i) => (
            <section key={d.key} className={`pd-card ${['fc-red', 'fc-spice', 'fc-sudan', 'fc-tiger', 'fc-palm'][i % 5]}${d.selected ? '' : ' ol-off'}`}>
              {many && (
                <div className="ol-draft-head">
                  <label className="ol-draft-pick">
                    <input type="checkbox" checked={d.selected} onChange={e => setDraft(d.key, { selected: e.target.checked })} />
                    <span>{tr('Attività {i} di {n}', { i: i + 1, n: drafts.length })}</span>
                  </label>
                  <button type="button" className="ol-draft-del" title={tr('Togli')} onClick={() => removeDraft(d.key)}>×</button>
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
                <textarea id={`t-${d.key}`} className="ol-title-input" rows={2} value={d.title} onChange={e => setDraft(d.key, { title: e.target.value.replace(/\n/g, ' ') })} required={d.selected} placeholder={tr("Descrivi l'azione...")} />
              </div>
              <div className="fc-field">
                <label htmlFor={`d-${d.key}`}>{tr('Descrizione')}</label>
                <textarea id={`d-${d.key}`} rows={5} value={d.description} onChange={e => setDraft(d.key, { description: e.target.value })} />
              </div>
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

          <button type="button" className="pd-btn ol-full ol-add" onClick={addDraft}>+ {tr("Aggiungi un'altra attività")}</button>

          {(mail.canSaveEml || showAtts) && (
            <section className="pd-card fc-aqua">
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>⎘</span>{tr('Allegati')}</h3>
              {many && <p className="fc-hint ol-att-hint">{tr('Vengono allegati a ogni attività creata.')}</p>}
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
          <button type="submit" className="pd-btn pd-btn-primary ol-full" disabled={saving || !chosen.length}>
            {saving ? tr('Creazione...') : saveLabel(chosen.length - nUpd, nUpd)}
          </button>
        </div>
      </form>
    </div>
  );
};

export default OutlookAddin;
