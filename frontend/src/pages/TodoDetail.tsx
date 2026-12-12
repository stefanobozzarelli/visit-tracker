import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { TodoItem, TodoAttachment } from '../types';
import { TodoUpdatesPanel } from '../components/TodoUpdatesPanel';
import { EmailSource } from '../components/EmailSource';
import { tr } from '../i18n';
import { useServerOffline } from '../hooks/useServerOffline';
import { DaFareOfflineNotice } from '../components/DaFareOfflineNotice';
import { fmtDay } from '../components/TodoUpdatesPanel';
import '../styles/ProjectDetail.css';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';

const STATUS_CONFIG: Record<string, string> = {
  todo: 'Aperta',
  in_progress: 'Aperta',
  waiting: 'Aperta',
  completed: 'Chiusa',
  done: 'Chiusa',
};

const TODO_STATUS_CLASS: Record<string, string> = { todo: '', in_progress: '', waiting: '', completed: 'ok', done: 'ok' };

export const TodoDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [todo, setTodo] = useState<TodoItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Offline: read only (developments from the local copy, email and attachments only online)
  const offline = useServerOffline();

  useEffect(() => {
    if (!id) return;
    const loadTodo = async () => {
      try {
        const res = await apiService.getTodoById(id);
        if (res.success && res.data) {
          setTodo(res.data);
        } else {
          setError(tr('Attività non trovata'));
        }
      } catch (err) {
        setError(tr("Errore nel caricamento dell'attività"));
      } finally {
        setLoading(false);
      }
    };
    loadTodo();
  }, [id]);

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center' }}>{tr('Caricamento...')}</div>;
  if (!todo) return <div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>{error || tr('Non trovato')}</div>;

  const statusLabel = (STATUS_CONFIG[todo.status] && tr(STATUS_CONFIG[todo.status])) || todo.status;
  const assignee = (todo as any).assigned_to_user?.name || '';
  const fmtSize = (n: number) => n < 1024 ? n + ' B' : n < 1024 * 1024 ? (n / 1024).toFixed(1) + ' KB' : (n / (1024 * 1024)).toFixed(1) + ' MB';
  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="pd-page td-page">
      <button className="pd-back" onClick={() => navigate('/tasks')}>← {tr('Indietro')}</button>

      <DaFareOfflineNotice />

      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Dettagli attività')}</span>
            {todo.status && <span className={`pd-status ${TODO_STATUS_CLASS[todo.status] || ''}`}><i />{statusLabel}</span>}
            {todo.due_date && <span className="pd-chip">{tr('Scadenza')}: {formatDate(todo.due_date)}</span>}
          </div>
          <h1 className="pd-title">{todo.title || '-'}</h1>
          {assignee && <p className="pd-subtitle">{tr('Assegnata a')}: {assignee}</p>}
        </div>
        <button className="pd-btn pd-btn-primary" disabled={offline} title={offline ? tr('Disponibile solo online') : undefined} onClick={() => navigate(`/todos/edit/${todo.id}`)}>{tr('Modifica')}</button>
      </header>

      <div className="pd-grid">
        <section className="pd-card" style={accent('#6F303A')}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Dettagli attività')}</h3>
          <div className="pd-fields">
            <div className="pd-field"><span className="pd-field-label">{tr('Titolo')}</span><span className={`pd-field-value${todo.title ? '' : ' empty'}`}>{todo.title || '—'}</span></div>
            <div className="pd-field"><span className="pd-field-label">{tr('Stato')}</span><span className="pd-field-value">{statusLabel || '—'}</span></div>
            <div className="pd-field"><span className="pd-field-label">{tr('Scadenza')}</span><span className={`pd-field-value${todo.due_date ? '' : ' empty'}`}>{formatDate(todo.due_date)}</span></div>
            <div className="pd-field"><span className="pd-field-label">{tr('Assegnata a')}</span><span className={`pd-field-value${assignee ? '' : ' empty'}`}>{assignee || '—'}</span></div>
            {todo.status === 'done' && (
              <div className="pd-field"><span className="pd-field-label">{tr('Completata')}</span><span className="pd-field-value">
                {todo.completed_at ? formatDate(todo.completed_at) : '—'}
                {todo.completed_by_user?.name ? ` · ${todo.completed_by_user.name}` : ''}
              </span></div>
            )}
          </div>
        </section>

        <section className="pd-card" style={accent('#A46F37')}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Descrizione')}</h3>
          <p className="pd-note">{todo.description || '-'}</p>
          {offline ? (
            [...(todo.updates || [])]
              .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || ''))
              .map(u => (
                <p key={u.id} className="pd-note">
                  <strong>{fmtDay(u.date)}{u.created_by_user?.name ? ` · ${u.created_by_user.name}` : ''}</strong>: {u.text}
                </p>
              ))
          ) : <TodoUpdatesPanel todoId={todo.id} />}
        </section>
      </div>

      {todo.source_email_id && offline && (
        <section className="pd-panel" style={accent('#94CCCF')}>
          <p className="pd-note">✉ {todo.source_email?.subject || tr('Email')} · {tr("L'email originale si apre solo online.")}</p>
        </section>
      )}
      {todo.source_email_id && !offline && (
        <section className="pd-panel" style={accent('#94CCCF')}>
          <EmailSource emailId={todo.source_email_id} todoId={todo.id} attachments={todo.attachments} />
        </section>
      )}

      {/* Attachments */}
      {todo.attachments && todo.attachments.length > 0 && (
        <section className="pd-panel" style={accent('#937D64')}>
          <div className="pd-panel-head"><h2>{tr('Allegati ({n})', { n: todo.attachments.length })}</h2></div>
          <div className="pd-list">
            {todo.attachments.map((att: TodoAttachment) => (
              <button
                key={att.id}
                type="button"
                className="pd-row"
                disabled={offline}
                title={offline ? tr('Disponibile solo online') : undefined}
                onClick={async () => {
                  try {
                    const res = await apiService.downloadTodoAttachment(todo.id, att.id);
                    if (res.success && res.data?.url) {
                      window.open(res.data.url, '_blank');
                    }
                  } catch {}
                }}
              >
                <div>
                  <strong>📄 {att.filename}</strong>
                  <small>{fmtSize(att.file_size)}</small>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default TodoDetail;
