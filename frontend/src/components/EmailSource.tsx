import React, { useEffect, useState } from 'react';
import { apiService } from '../services/api';
import { TodoAttachment } from '../types';
import { tr } from '../i18n';
import '../styles/EmailSource.css';

type SourceEmail = {
  id: string; subject: string; from_address: string; sent_at: string; body: string;
  source: string; web_link: string; created_at: string;
};

const fmtWhen = (s: string) => {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * The email a Da Fare item was created from (forwarded to TradeFlow or from the Outlook button):
 * sender, date, text, the files saved with the task and, from Outlook, a link back to the email.
 */
export const EmailSource: React.FC<{
  emailId: string;
  todoId?: string;
  attachments?: TodoAttachment[];
  onClose?: () => void;
}> = ({ emailId, todoId, attachments, onClose }) => {
  const [mail, setMail] = useState<SourceEmail | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    setMail(null); setError(false);
    apiService.getSourceEmail(emailId)
      .then(r => { if (alive) { if (r?.success && r.data) setMail(r.data); else setError(true); } })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [emailId]);

  const openFile = async (att: TodoAttachment) => {
    if (!todoId) return;
    try {
      const res = await apiService.downloadTodoAttachment(todoId, att.id);
      if (res.success && res.data?.url) window.open(res.data.url, '_blank');
    } catch { /* ignore */ }
  };

  return (
    <div className="es-box">
      <div className="es-head">
        <span>{tr('Email originale')}</span>
        {onClose && <button type="button" className="es-close" onClick={onClose} aria-label={tr('Chiudi')}>✕</button>}
      </div>
      {error && <div className="es-muted">{tr('Email non disponibile')}</div>}
      {!error && !mail && <div className="es-muted">{tr('Caricamento...')}</div>}
      {mail && (
        <div className="es-card">
          <div className="es-subject">{mail.subject || tr('(senza oggetto)')}</div>
          {mail.from_address && <div className="es-kv">{tr('Da')} <b>{mail.from_address}</b></div>}
          {mail.sent_at && <div className="es-kv">{tr('Ricevuta')} <b>{fmtWhen(mail.sent_at)}</b></div>}
          <div className="es-kv">
            {mail.source === 'outlook' ? tr('Creata dal pulsante Outlook') : tr('Inoltrata a TradeFlow')}
            {' · '}{fmtWhen(mail.created_at)}
          </div>
          {mail.body && <div className="es-body">{mail.body}</div>}
          {(attachments || []).map(att => (
            <button key={att.id} type="button" className="es-att" onClick={() => openFile(att)}>
              <span>{att.filename.toLowerCase().endsWith('.eml') ? '✉' : '📎'} {att.filename}</span>
              <small>{fmtSize(att.file_size)}</small>
            </button>
          ))}
          {mail.web_link && (
            <div className="es-btns">
              <a className="pd-btn pd-btn-primary pd-btn-sm" href={mail.web_link} target="_blank" rel="noreferrer">{tr('Apri in Outlook')}</a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default EmailSource;
