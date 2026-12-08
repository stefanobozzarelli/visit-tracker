import React, { useEffect, useState } from 'react';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { TodoUpdate } from '../types';
import { tr } from '../i18n';
import '../styles/TodoUpdates.css';

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// 'YYYY-MM-DD' -> 'DD/MM/YYYY' without going through time zones
export const fmtDay = (s?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (s || '');
};
// Enter in a one-line field must not submit the task form around the panel
const noSubmit = (e: React.KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); };

/**
 * "Sviluppi" of a task: dated notes with who wrote them, newest first. Anyone who can see the
 * task can add one; the author or an admin/manager can change or delete it. Without a todoId
 * (task not saved yet) it only says that sviluppi can be added after saving.
 */
export const TodoUpdatesPanel: React.FC<{ todoId?: string | null; onChange?: (updates: TodoUpdate[]) => void }> = ({ todoId, onChange }) => {
  const { user } = useAuth();
  const isManager = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';
  const [updates, setUpdates] = useState<TodoUpdate[]>([]);
  const [date, setDate] = useState(todayStr());
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editText, setEditText] = useState('');

  const set = (list: TodoUpdate[]) => { setUpdates(list); onChange?.(list); };
  const load = async () => {
    if (!todoId) return;
    try {
      const r = await apiService.getTodoUpdates(todoId);
      if (r.success && r.data) set(r.data);
    } catch { /* ignore */ }
  };
  useEffect(() => { load(); }, [todoId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!todoId) {
    return (
      <div className="tu-panel">
        <div className="tu-head"><span className="tu-label">{tr('Sviluppi')}</span></div>
        <p className="tu-hint">{tr("Potrai aggiungere gli sviluppi dopo aver creato l'attività.")}</p>
      </div>
    );
  }

  const add = async () => {
    if (!text.trim() || !date) { setError(tr('Scrivi lo sviluppo e scegli la data')); return; }
    setSaving(true); setError('');
    try {
      const r = await apiService.addTodoUpdate(todoId, { date, text: text.trim() });
      if (r.success) { setText(''); setDate(todayStr()); await load(); }
      else setError(r.error || tr("Errore nel salvataggio dello sviluppo"));
    } catch { setError(tr("Errore nel salvataggio dello sviluppo")); }
    finally { setSaving(false); }
  };

  const saveEdit = async () => {
    if (!editId || !editText.trim() || !editDate) return;
    setSaving(true); setError('');
    try {
      await apiService.editTodoUpdate(todoId, editId, { date: editDate, text: editText.trim() });
      setEditId(null); await load();
    } catch { setError(tr("Errore nel salvataggio dello sviluppo")); }
    finally { setSaving(false); }
  };

  const remove = async (u: TodoUpdate) => {
    if (!window.confirm(tr('Eliminare questo sviluppo?'))) return;
    try { await apiService.deleteTodoUpdate(todoId, u.id); await load(); }
    catch { setError(tr("Errore durante la cancellazione")); }
  };

  const canChange = (u: TodoUpdate) => isManager || String(u.created_by_user_id) === String(user?.id);

  return (
    <div className="tu-panel">
      <div className="tu-head">
        <span className="tu-label">{tr('Sviluppi')}{updates.length > 0 ? ` (${updates.length})` : ''}</span>
      </div>

      {updates.length > 0 ? (
        <ul className="tu-list">
          {updates.map(u => (
            <li key={u.id} className="tu-item">
              {editId === u.id ? (
                <div className="tu-form">
                  <input type="date" value={editDate} onChange={e => setEditDate(e.target.value)} onKeyDown={noSubmit} />
                  <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={2} />
                  <div className="tu-form-actions">
                    <button type="button" className="pd-btn pd-btn-sm" onClick={() => setEditId(null)}>{tr('Annulla')}</button>
                    <button type="button" className="pd-btn pd-btn-primary pd-btn-sm" onClick={saveEdit} disabled={saving}>{tr('Salva')}</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="tu-meta">
                    <span className="tu-date">{fmtDay(u.date)}</span>
                    <span className="tu-author">{u.created_by_user?.name || '—'}</span>
                    {canChange(u) && (
                      <span className="tu-actions">
                        <button type="button" title={tr('Modifica')} onClick={() => { setEditId(u.id); setEditDate(u.date?.slice(0, 10)); setEditText(u.text); }}>✎</button>
                        <button type="button" title={tr('Elimina')} onClick={() => remove(u)}>✕</button>
                      </span>
                    )}
                  </div>
                  <p className="tu-text">{u.text}</p>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="tu-hint">{tr('Ancora nessuno sviluppo.')}</p>
      )}

      <div className="tu-form tu-new">
        <input type="date" value={date} onChange={e => setDate(e.target.value)} onKeyDown={noSubmit} aria-label={tr('Data')} />
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={tr("Scrivi com'è andata, cosa è cambiato...")}
          rows={2}
        />
        <div className="tu-form-actions">
          <button type="button" className="pd-btn pd-btn-primary pd-btn-sm" onClick={add} disabled={saving || !text.trim()}>
            {saving ? tr('Salvataggio...') : tr('+ Aggiungi sviluppo')}
          </button>
        </div>
      </div>
      {error && <p className="tu-error">{error}</p>}
    </div>
  );
};

export default TodoUpdatesPanel;
