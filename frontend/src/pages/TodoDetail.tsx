import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { TodoItem, TodoAttachment } from '../types';
import { TodoistDeletedNotice } from '../components/TodoistDeletedNotice';
import { tr } from '../i18n';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';

const STATUS_CONFIG: Record<string, string> = {
  todo: 'Da fare',
  in_progress: 'In corso',
  waiting: 'In attesa',
  completed: 'Completata',
  done: 'Completata',
};

export const TodoDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [todo, setTodo] = useState<TodoItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
  if (!todo) return <div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>{tr('Non trovato')}</div>;

  return (
    <div style={{ padding: '2rem', maxWidth: '900px', margin: '0 auto' }}>
      <button onClick={() => navigate('/tasks')} style={{ marginBottom: '1rem', padding: '0.5rem 1rem', background: '#f0f0f0', border: '1px solid #ddd', borderRadius: '4px', cursor: 'pointer' }}>
        ← {tr('Indietro')}
      </button>

      <h1 style={{ marginBottom: '1.5rem' }}>{tr('Dettagli attività')}</h1>

      {todo.todoist_deleted_at && (
        <TodoistDeletedNotice
          todoId={todo.id}
          deletedAt={todo.todoist_deleted_at}
          onResolved={(deleted) => {
            if (deleted) navigate('/tasks');
            else setTodo({ ...todo, todoist_deleted_at: null });
          }}
        />
      )}

      <div style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '2rem', marginBottom: '2rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Titolo')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{todo.title || '-'}</p>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Stato')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{(STATUS_CONFIG[todo.status] && tr(STATUS_CONFIG[todo.status])) || todo.status}</p>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Scadenza')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{formatDate(todo.due_date)}</p>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Assegnata a')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{(todo as any).assigned_to_user?.name || '-'}</p>
          </div>
        </div>

        <div style={{ marginBottom: '2rem' }}>
          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Descrizione')}</label>
          <p style={{ margin: 0, fontSize: '1rem', whiteSpace: 'pre-wrap' }}>{todo.description || '-'}</p>
        </div>

        {/* Attachments */}
        {todo.attachments && todo.attachments.length > 0 && (
          <div style={{ marginTop: '2rem', paddingTop: '2rem', borderTop: '1px solid #e0e0e0' }}>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.75rem' }}>{tr('Allegati ({n})', { n: todo.attachments.length })}</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {todo.attachments.map((att: TodoAttachment) => (
                  <div key={att.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 0.75rem', background: '#fafafa', border: '1px solid #e8e8e8', borderRadius: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}
                      onClick={async () => {
                        try {
                          const res = await apiService.downloadTodoAttachment(todo.id, att.id);
                          if (res.success && res.data?.url) {
                            window.open(res.data.url, '_blank');
                          }
                        } catch {}
                      }}
                    >
                      <span style={{ fontSize: '1.1rem' }}>📄</span>
                      <span style={{ fontSize: '0.9rem', fontWeight: '500', color: 'var(--color-info)' }}>{att.filename}</span>
                      <span style={{ fontSize: '0.8rem', color: '#999' }}>
                        {att.file_size < 1024 ? att.file_size + ' B' : att.file_size < 1024 * 1024 ? (att.file_size / 1024).toFixed(1) + ' KB' : (att.file_size / (1024 * 1024)).toFixed(1) + ' MB'}
                      </span>
                    </div>
                  </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ marginTop: '2rem', paddingTop: '2rem', borderTop: '1px solid #e0e0e0' }}>
          <button
            onClick={() => navigate(`/todos/edit/${todo.id}`)}
            style={{ padding: '0.6rem 1.2rem', background: 'var(--color-info)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '1rem' }}
          >
            {tr('Modifica')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default TodoDetail;
