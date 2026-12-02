import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Claim, ClaimMovement, Client, Company, User, TodoItem } from '../types';
import '../styles/Claims.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/FormChrome.css';
import '../styles/restyle/ClaimForm.css';
import { tr } from '../i18n';

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'completed';
const TASK_STATUS_CONFIG: Record<TaskStatus, { label: string; dot: string }> = {
  todo:        { label: 'Da fare',       dot: '#A46F37' },
  in_progress: { label: 'In corso', dot: '#6F303A' },
  waiting:     { label: 'In attesa',     dot: '#6e6e73' },
  completed:   { label: 'Completata',   dot: '#5F6330' },
};

const ClaimTaskStatusPill: React.FC<{
  task: TodoItem;
  onStatusChange: (taskId: string, newStatus: string) => void;
}> = ({ task, onStatusChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const status: TaskStatus = task.status === 'done' ? 'completed' : (task.status as TaskStatus in TASK_STATUS_CONFIG ? task.status as TaskStatus : 'todo');

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (open && ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className={`task-status-pill status-${status}`}
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
      >
        <span className="status-dot" />
        {(TASK_STATUS_CONFIG[status]?.label && tr(TASK_STATUS_CONFIG[status].label)) || task.status}
      </button>
      {open && (
        <div className="task-status-dropdown">
          {(Object.keys(TASK_STATUS_CONFIG) as TaskStatus[]).map(s => (
            <button
              key={s}
              type="button"
              className={`task-status-option${s === status ? ' selected' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                const apiStatus = s === 'completed' ? 'done' : s;
                onStatusChange(task.id, apiStatus);
                setOpen(false);
              }}
            >
              <span className="status-dot" style={{ color: TASK_STATUS_CONFIG[s].dot }} />
              {tr(TASK_STATUS_CONFIG[s].label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const ClaimForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(id);
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';

  // Data
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [movements, setMovements] = useState<ClaimMovement[]>([]);

  // Form state
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [date, setDate] = useState('');
  const [comments, setComments] = useState('');
  const [status, setStatus] = useState<string>('open');

  // New movement form
  const [newMovDate, setNewMovDate] = useState('');
  const [newMovAction, setNewMovAction] = useState('');
  const [newMovFiles, setNewMovFiles] = useState<File[]>([]);

  // Tasks no longer created inline - using button to navigate to task form
  // Existing tasks linked to this claim
  const [existingTasks, setExistingTasks] = useState<TodoItem[]>([]);
  const movFileInputRef = useRef<HTMLInputElement>(null);

  // Editing movement
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);
  const [editMovDate, setEditMovDate] = useState('');
  const [editMovAction, setEditMovAction] = useState('');

  // UI
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [addingMovement, setAddingMovement] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(''), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

  useEffect(() => {
    if (error) {
      const t = setTimeout(() => setError(''), 6000);
      return () => clearTimeout(t);
    }
  }, [error]);

  // ---- Load data ----
  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);

      // Load clients
      try {
        const r = await apiService.getClients();
        if (r.success && r.data) {
          setClients(r.data.sort((a: Client, b: Client) => a.name.localeCompare(b.name)));
          if (!isEdit) {
            const urlClientId = searchParams.get('clientId');
            if (urlClientId) setClientId(urlClientId);
          }
        }
      } catch {}

      // Load companies
      try {
        const r = await apiService.getCompanies();
        if (r.success && r.data) {
          setCompanies(r.data.sort((a: Company, b: Company) => a.name.localeCompare(b.name)));
        }
      } catch {}

      // Load users
      try {
        const r = await apiService.getUsers();
        if (r.success && r.data) {
          setUsers(r.data.sort((a: User, b: User) => a.name.localeCompare(b.name)));
        }
      } catch {}

      // Load claim in edit mode
      if (isEdit && id) {
        try {
          const r = await apiService.getClaimById(id);
          if (r.success && r.data) {
            const claim: Claim = r.data;
            setClientId(claim.client_id);
            setCompanyId(claim.company_id);
            setDate(claim.date ? claim.date.substring(0, 10) : '');
            setComments(claim.comments || '');
            setStatus(claim.status);
            setMovements(claim.movements || []);
          }
        } catch {
          setError(tr('Errore nel caricamento del reclamo'));
        }

        // Load tasks linked to this claim
        try {
          const taskRes = await apiService.getTodosByClaimId(id);
          if (taskRes.success && taskRes.data) {
            setExistingTasks(taskRes.data);
          }
        } catch {}
      }
    } finally {
      setLoading(false);
    }
  };

  // ---- Submit ----
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (isEdit && id) {
        // Update
        const res = await apiService.updateClaim(id, {
          client_id: clientId,
          company_id: companyId,
          date,
          comments,
          status,
        });
        if (res.success) {
          setSuccess(tr('Reclamo aggiornato'));
          navigate('/claims');
        } else {
          setError(res.error || tr("Errore nell'aggiornamento del reclamo"));
        }
      } else {
        // Create
        const res = await apiService.createClaim({
          client_id: clientId,
          company_id: companyId,
          date,
          comments,
        });
        if (res.success && res.data) {
          setSuccess(tr('Reclamo creato'));
          navigate('/claims');
        } else {
          setError(res.error || tr('Errore nella creazione del reclamo'));
        }
      }
    } catch (err) {
      setError((err as Error).message || tr('Errore nel salvataggio del reclamo'));
    } finally {
      setSubmitting(false);
    }
  };


  // ---- Movements ----
  const handleAddMovement = async () => {
    if (!id || !newMovDate || !newMovAction.trim()) return;
    setAddingMovement(true);
    try {
      const res = await apiService.addClaimMovement(id, {
        date: newMovDate,
        action: newMovAction,
      });
      if (res.success && res.data) {
        const newMovement = res.data;
        // Upload files for this movement
        if (newMovFiles.length > 0) {
          for (const file of newMovFiles) {
            try {
              await apiService.uploadClaimMovementAttachment(id, newMovement.id, file);
            } catch { /* non-blocking */ }
          }
        }
        // Reload claim to get updated movements with attachments
        try {
          const claimRes = await apiService.getClaimById(id);
          if (claimRes.success && claimRes.data) {
            setMovements(claimRes.data.movements || []);
          }
        } catch {}
        setNewMovDate('');
        setNewMovAction('');
        setNewMovFiles([]);
        setSuccess(tr('Movimento aggiunto'));
      } else {
        setError(res.error || tr("Errore nell'aggiunta del movimento"));
      }
    } catch {
      setError(tr("Errore nell'aggiunta del movimento"));
    } finally {
      setAddingMovement(false);
    }
  };

  const handleDeleteMovement = async (movementId: string) => {
    if (!id || !window.confirm(tr('Eliminare questo movimento?'))) return;
    try {
      await apiService.deleteClaimMovement(id, movementId);
      setMovements(prev => prev.filter(m => m.id !== movementId));
      setSuccess(tr('Movimento eliminato'));
    } catch {
      setError(tr("Errore nell'eliminazione del movimento"));
    }
  };

  const handleDownloadAttachment = async (movementId: string, attachmentId: string, filename: string) => {
    if (!id) return;
    try {
      const res = await apiService.downloadClaimMovementAttachment(id, movementId, attachmentId);
      if (res.success && res.data?.url) {
        const a = document.createElement('a');
        a.href = res.data.url;
        a.download = filename;
        a.target = '_blank';
        a.click();
      }
    } catch {
      setError(tr("Errore nel download dell'allegato"));
    }
  };

  const handleDeleteAttachment = async (movementId: string, attachmentId: string) => {
    if (!id || !window.confirm(tr('Eliminare questo allegato?'))) return;
    try {
      await apiService.deleteClaimMovementAttachment(id, movementId, attachmentId);
      // Update local state
      setMovements(prev => prev.map(m => {
        if (m.id === movementId) {
          return {
            ...m,
            attachments: (m.attachments || []).filter(a => a.id !== attachmentId),
          };
        }
        return m;
      }));
      setSuccess(tr('Allegato eliminato'));
    } catch {
      setError(tr("Errore nell'eliminazione dell'allegato"));
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="claim-form-page pd-page fc-page"><div className="fc-loading">{tr('Caricamento...')}</div></div>;
  }

  return (
    <div className="claim-form-page pd-page fc-page">
      <button type="button" className="pd-back" onClick={() => navigate(searchParams.get('returnTo') || '/claims')}>
        &larr; {tr('Torna ai reclami')}
      </button>

      {/* Header */}
      <header className="pd-hero fc-hero">
        <div className="fc-hero-main">
          <span className="fc-hero-icon" aria-hidden>!</span>
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{tr('Reclamo')}</span>
              {isEdit && (
                <span className={`pd-status ${status === 'resolved' ? 'ok' : status === 'closed' ? 'done' : status === 'in_progress' ? 'pause' : 'stop'}`}>
                  <i />{status === 'resolved' ? tr('Risolto') : status === 'closed' ? tr('Chiuso') : status === 'in_progress' ? tr('In corso') : tr('Aperto')}
                </span>
              )}
            </div>
            <h1 className="pd-title">{isEdit ? tr('Modifica reclamo') : tr('Nuovo reclamo')}</h1>
            <p className="pd-subtitle">
              {[clients.find(c => c.id === clientId)?.name, companies.find(c => c.id === companyId)?.name].filter(Boolean).join(' · ') || tr('Cliente, fornitore e dettagli del reclamo')}
            </p>
          </div>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="fc-alert fc-alert-error">{error}</div>}
      {success && <div className="fc-alert fc-alert-success">{success}</div>}

      {/* Form */}
        <form onSubmit={handleSubmit}>
          <div className="fc-stack">
          <section className="pd-card fc-red">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Dati del reclamo')}</h3>
          <div className="fc-grid">
            <div className="fc-field">
              <label>{tr('Cliente')} *</label>
              <select value={clientId} onChange={e => setClientId(e.target.value)} required>
                <option value="">{tr('Seleziona un cliente')}</option>
                {clients.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="fc-field">
              <label>{tr('Fornitore')} *</label>
              <select value={companyId} onChange={e => setCompanyId(e.target.value)} required>
                <option value="">{tr('Seleziona un fornitore')}</option>
                {companies.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="fc-field">
              <label>{tr('Data')} *</label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                required
              />
            </div>
            {isEdit && (
              <div className="fc-field">
                <label>{tr('Stato')}</label>
                <select value={status} onChange={e => setStatus(e.target.value)}>
                  <option value="open">{tr('Aperto')}</option>
                  <option value="in_progress">{tr('In corso')}</option>
                  <option value="resolved">{tr('Risolto')}</option>
                  <option value="closed">{tr('Chiuso')}</option>
                </select>
              </div>
            )}
          </div>
          </section>

          <section className="pd-card fc-tiger">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Commenti')}</h3>
          <div className="fc-field">
            <textarea
              aria-label={tr('Commenti')}
              value={comments}
              onChange={e => setComments(e.target.value)}
              rows={4}
              placeholder={tr('Descrivi i dettagli del reclamo...')}
            />
          </div>
          </section>

          {/* ---- Movements Section (edit mode only) ---- */}
          {isEdit && id && (
            <section className="claim-movements-section pd-card fc-spice">
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>↻</span>{tr('Movimenti')} <span className="fc-count">({movements.length})</span></h3>

              {movements.length === 0 && (
                <p className="fc-empty" style={{ marginBottom: '0.75rem' }}>
                  {tr('Nessun movimento.')}
                </p>
              )}

              {movements.map(mov => (
                <div key={mov.id} className="claim-movement-item">
                  {editingMovementId === mov.id ? (
                    /* Editing mode */
                    <>
                      <div className="claim-add-movement-row" style={{ marginBottom: '0.5rem' }}>
                        <input type="date" value={editMovDate} onChange={e => setEditMovDate(e.target.value)} />
                        <textarea value={editMovAction} onChange={e => setEditMovAction(e.target.value)} rows={2} />
                        <button
                          type="button" className="claim-movement-add-btn"
                          onClick={async () => {
                            if (!id) return;
                            try {
                              await apiService.updateClaimMovement(id, mov.id, { date: editMovDate, action: editMovAction });
                              const claimRes = await apiService.getClaimById(id);
                              if (claimRes.success && claimRes.data) setMovements(claimRes.data.movements || []);
                              setEditingMovementId(null);
                              setSuccess(tr('Movimento aggiornato'));
                            } catch { setError(tr("Errore nell'aggiornamento del movimento")); }
                          }}
                        >{tr('Salva')}</button>
                        <button type="button" className="claim-movement-delete" onClick={() => setEditingMovementId(null)}>{tr('Annulla')}</button>
                      </div>
                    </>
                  ) : (
                    /* View mode */
                    <>
                      <div className="claim-movement-header">
                        <div>
                          <span className="claim-movement-date">{formatDate(mov.date)}</span>
                          {mov.created_by_user && (
                            <span className="claim-movement-by">{tr('di {name}', { name: mov.created_by_user.name })}</span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button
                            type="button" className="claim-movement-delete claim-movement-edit"
                            onClick={() => { setEditingMovementId(mov.id); setEditMovDate(mov.date?.substring(0, 10) || ''); setEditMovAction(mov.action || ''); }}
                          >{tr('Modifica')}</button>
                          <button type="button" className="claim-movement-delete" onClick={() => handleDeleteMovement(mov.id)}>{tr('Elimina')}</button>
                        </div>
                      </div>
                      <div className="claim-movement-action">{mov.action}</div>
                    </>
                  )}

                  {(mov.attachments?.length ?? 0) > 0 && (
                    <div className="claim-movement-attachments">
                      {mov.attachments!.map(att => (
                        <span key={att.id} className="claim-attachment-chip">
                          {att.filename}
                          <button type="button" className="download-btn" title={tr('Scarica')} onClick={() => handleDownloadAttachment(mov.id, att.id, att.filename)}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                          </button>
                          <button type="button" className="delete-btn" title={tr('Elimina')} onClick={() => handleDeleteAttachment(mov.id, att.id)}>&times;</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {/* Add new movement */}
              <div className="claim-add-movement">
                <h4>{tr('Aggiungi movimento')}</h4>
                <div className="claim-add-movement-row">
                  <input
                    type="date"
                    value={newMovDate}
                    onChange={e => setNewMovDate(e.target.value)}
                    placeholder={tr('Data')}
                  />
                  <textarea
                    value={newMovAction}
                    onChange={e => setNewMovAction(e.target.value)}
                    placeholder={tr("Descrivi l'azione intrapresa...")}
                    rows={1}
                  />
                  <button
                    type="button"
                    className="claim-movement-add-btn"
                    onClick={handleAddMovement}
                    disabled={addingMovement || !newMovDate || !newMovAction.trim()}
                  >
                    {addingMovement ? tr('Aggiunta...') : tr('Aggiungi')}
                  </button>
                </div>
                <div className="claim-add-movement-files">
                  <input
                    ref={movFileInputRef}
                    type="file"
                    multiple
                    style={{ position: 'absolute', width: 0, height: 0, opacity: 0, overflow: 'hidden' }}
                    onChange={e => {
                      if (e.target.files && e.target.files.length > 0) {
                        const files = Array.from(e.target.files);
                        setNewMovFiles(prev => [...prev, ...files]);
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    className="claim-add-movement-file-label"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (movFileInputRef.current) {
                        movFileInputRef.current.click();
                      }
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
                    </svg>
                    {tr('Allega file')}
                  </button>
                  {newMovFiles.map((file, idx) => (
                    <span key={idx} className="claim-add-movement-file-chip">
                      {file.name}
                      <button
                        type="button"
                        onClick={() => setNewMovFiles(prev => prev.filter((_, i) => i !== idx))}
                      >
                        &times;
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* ---- Tasks Section ---- */}
          <section className="claim-tasks-section pd-card fc-sudan">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✓</span>{tr('Attività')}</h3>

            {/* Existing tasks linked to this claim */}
            {isEdit && existingTasks.length > 0 && (
              <div className="claim-existing-tasks clf-table-wrap">
                <table className="claim-existing-tasks-table clf-mini-table">
                  <thead>
                    <tr>
                      <th>{tr('Attività')}</th>
                      <th>{tr('Assegnata a')}</th>
                      <th>{tr('Scadenza')}</th>
                      <th>{tr('Stato')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {existingTasks.map(t => {
                      const normStatus = t.status === 'done' ? 'completed' : t.status;
                      const statusConf: Record<string, { bg: string; color: string; label: string; dot: string }> = {
                        todo:        { bg: 'rgba(164,111,55,0.08)', color: '#87592A', label: 'To Do', dot: '#A46F37' },
                        in_progress: { bg: 'rgba(111, 48, 58,0.08)',  color: '#6F303A', label: 'In Progress', dot: '#6F303A' },
                        waiting:     { bg: 'rgba(168,162,158,0.08)',color: '#6e6e73', label: 'Waiting', dot: '#6e6e73' },
                        completed:   { bg: 'rgba(122,126,58,0.08)', color: '#5F6330', label: 'Completed', dot: '#5F6330' },
                      };
                      const st = statusConf[normStatus] || statusConf.todo;
                      return (
                        <tr key={t.id}>
                          <td
                            className="clf-mini-link"
                            style={{ cursor: 'pointer' }}
                            onClick={() => navigate(`/tasks?highlight=${t.id}`)}
                          >
                            {t.title}
                          </td>
                          <td>{t.assigned_to_user?.name || '-'}</td>
                          <td>{t.due_date ? formatDate(t.due_date) : '-'}</td>
                          <td>
                            <ClaimTaskStatusPill
                              task={t}
                              onStatusChange={async (taskId, newStatus) => {
                                try {
                                  await apiService.updateTodo(taskId, { status: newStatus });
                                  setExistingTasks(prev => prev.map(task => task.id === taskId ? { ...task, status: newStatus as any } : task));
                                } catch {}
                              }}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Button to create task - navigates to task form */}
            {isEdit && id && (
              <button
                type="button"
                className="fc-btn-ghost"
                onClick={() => navigate(`/todos/new?clientId=${clientId}&companyId=${companyId}&claimId=${id}`)}
              >
                + {tr('Crea attività')}
              </button>
            )}
            {!isEdit && (
              <p className="claim-tasks-hint fc-empty">
                {tr('Salva prima il reclamo, poi potrai creare attività.')}
              </p>
            )}
          </section>
          </div>

          {/* Form actions */}
          <div className="fc-actions">
            <button type="button" className="pd-btn" onClick={() => navigate('/claims')}>
              {tr('Annulla')}
            </button>
            <button type="submit" className="pd-btn pd-btn-primary" disabled={submitting}>
              {submitting ? tr('Salvataggio...') : isEdit ? tr('Aggiorna reclamo') : tr('Crea reclamo')}
            </button>
          </div>
        </form>
    </div>
  );
};

export default ClaimForm;
