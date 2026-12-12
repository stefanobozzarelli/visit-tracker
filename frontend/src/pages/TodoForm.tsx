import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, Company, User, TodoAttachment } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/restyle/FormChrome.css';
import '../styles/TodoForm.css';
import { TodoUpdatesPanel } from '../components/TodoUpdatesPanel';
import { SearchSelect } from '../components/SearchSelect';
import { tr } from '../i18n';
import { useServerOffline } from '../hooks/useServerOffline';
import { DaFareOfflineNotice } from '../components/DaFareOfflineNotice';
import { ReminderCalendarFields, toLocalInput, fromLocalInput } from '../components/ReminderCalendarFields';

export const TodoForm = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { id: editId } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isEdit = !!editId;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [assignedToUserId, setAssignedToUserId] = useState(user?.id || '');
  const [dueDate, setDueDate] = useState('');
  const [visitReportId, setVisitReportId] = useState('');
  const [visitId, setVisitId] = useState('');
  const [claimId, setClaimId] = useState('');
  const [companyVisitId, setCompanyVisitId] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const [status, setStatus] = useState('todo');
  const [priority, setPriority] = useState(1);
  const [category, setCategory] = useState('work');
  const [reminder, setReminder] = useState('');
  // Personale: only for me, no client/supplier/assignee to choose
  const isPersonal = category === 'personal';
  useEffect(() => {
    if (!isPersonal) return;
    setClientId(''); setCompanyId('');
    if (user?.id) setAssignedToUserId(user.id);
  }, [isPersonal]);  // eslint-disable-line react-hooks/exhaustive-deps
  const [calendarId, setCalendarId] = useState('');

  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  // Attachments - saved (edit mode)
  const [attachments, setAttachments] = useState<TodoAttachment[]>([]);
  // Pending files - not yet uploaded (create mode)
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  // Offline: the task is saved on the device and sent later; attachments need the network
  const offline = useServerOffline();
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const urlClientId = searchParams.get('clientId');
    const urlCompanyId = searchParams.get('companyId');
    const urlVisitReportId = searchParams.get('visitReportId');
    const urlVisitId = searchParams.get('visitId');
    const urlClaimId = searchParams.get('claimId');
    const urlCompanyVisitId = searchParams.get('companyVisitId');
    const urlOpportunityId = searchParams.get('opportunityId');

    if (urlClientId) setClientId(urlClientId);
    if (urlCompanyId) setCompanyId(urlCompanyId);
    if (urlVisitReportId) setVisitReportId(urlVisitReportId);
    if (urlVisitId) setVisitId(urlVisitId);
    if (urlClaimId) setClaimId(urlClaimId);
    if (urlCompanyVisitId) setCompanyVisitId(urlCompanyVisitId);
    if (urlOpportunityId) setOpportunityId(urlOpportunityId);

    loadData();
  }, []);

  const loadData = async () => {
    setLoadingData(true);
    try {
      const clientsRes = await apiService.getClients();
      if (clientsRes.success && clientsRes.data) setClients(clientsRes.data);
    } catch {}

    try {
      const companiesRes = await apiService.getCompanies();
      if (companiesRes.success && companiesRes.data) setCompanies(companiesRes.data);
    } catch {}

    try {
      const usersRes = await apiService.getUsers();
      if (usersRes.success && usersRes.data) setUsers(usersRes.data);
    } catch {}

    // Load existing todo for edit mode
    if (editId) {
      try {
        const isAdmin = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';
        const res = isAdmin
          ? await apiService.getTodos()
          : await apiService.getMyTodos();
        if (res.success) {
          const all = Array.isArray(res.data) ? res.data : [];
          const todo = all.find((t: any) => t.id === editId);
          if (todo) {
            setTitle(todo.title || '');
            setDescription(todo.description || '');
            setClientId(todo.client_id || '');
            setCompanyId(todo.company_id || '');
            setAssignedToUserId(todo.assigned_to_user_id || '');
            setStatus(todo.status === 'done' ? 'done' : 'todo');
            setPriority(todo.priority || 1);
            setCategory(todo.category || 'work');
            setVisitReportId(todo.visit_report_id || '');
            setVisitId(todo.visit_id || '');
            setClaimId(todo.claim_id || '');
            setCompanyVisitId(todo.company_visit_id || '');
            setReminder(toLocalInput(todo.reminder_at));
            setCalendarId(todo.calendar_id || '');
            if (todo.due_date) {
              setDueDate(new Date(todo.due_date).toISOString().split('T')[0]);
            }
          }
        }
      } catch {}

      // Load attachments
      try {
        const attRes = await apiService.getTodoAttachments(editId);
        if (attRes.success && attRes.data) {
          setAttachments(attRes.data);
        }
      } catch {}
    }
    setLoadingData(false);
  };

  // Handle file selection - in edit mode upload immediately, in create mode queue
  const handleFileSelect = async (files: FileList | null) => {
    if (!files) return;

    if (isEdit && editId) {
      // Edit mode: upload immediately
      setUploading(true);
      setError('');
      try {
        for (let i = 0; i < files.length; i++) {
          await apiService.uploadTodoAttachment(editId, files[i]);
        }
        const attRes = await apiService.getTodoAttachments(editId);
        if (attRes.success && attRes.data) {
          setAttachments(attRes.data);
        }
        setSuccess(tr('File caricato con successo'));
        setTimeout(() => setSuccess(''), 3000);
      } catch {
        setError(tr('Errore durante il caricamento del file'));
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } else {
      // Create mode: queue files for upload after task creation
      const newFiles = Array.from(files);
      setPendingFiles(prev => [...prev, ...newFiles]);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemovePendingFile = (index: number) => {
    setPendingFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleDeleteAttachment = async (attachmentId: string, filename: string) => {
    if (!editId) return;
    if (!window.confirm(tr('Eliminare "{name}"?', { name: filename }))) return;
    try {
      await apiService.deleteTodoAttachment(editId, attachmentId);
      setAttachments(prev => prev.filter(a => a.id !== attachmentId));
    } catch {
      setError(tr('Errore durante la cancellazione'));
    }
  };

  const handleDownloadAttachment = async (attachmentId: string) => {
    if (!editId) return;
    try {
      const res = await apiService.downloadTodoAttachment(editId, attachmentId);
      if (res.success && res.data?.url) {
        window.open(res.data.url, '_blank');
      }
    } catch {
      setError(tr('Errore durante il download'));
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!title || !assignedToUserId) {
      setError(tr('Compila tutti i campi obbligatori'));
      return;
    }

    try {
      setLoading(true);
      const returnTo = searchParams.get('returnTo');
      const navigateAfterSave = () => navigate(returnTo || '/tasks');

      if (isEdit) {
        const response = await apiService.updateTodo(editId!, {
          title,
          description,
          clientId: clientId,
          companyId: companyId,
          assignedToUserId,
          status,
          dueDate: dueDate || undefined,
          priority,
          category,
          reminderAt: fromLocalInput(reminder),
          calendarId: calendarId || null,
        });
        if (response.success) {
          setSuccess((response as any).offline ? tr('Salvata sul dispositivo: verrà inviata appena torni online') : tr('Attività aggiornata con successo'));
          setTimeout(navigateAfterSave, 1000);
        }
      } else {
        const response = await apiService.createTodo(
          title,
          clientId,
          companyId,
          assignedToUserId,
          dueDate ? new Date(dueDate).toISOString().split('T')[0] : undefined,
          visitReportId || undefined,
          claimId || undefined,
          visitId || undefined,
          companyVisitId || undefined,
          priority,
          opportunityId || undefined,
          category,
          description || undefined,
          undefined,
          { reminderAt: fromLocalInput(reminder), calendarId: calendarId || null },
        );
        if (response.success && (response as any).offline) {
          setSuccess(tr('Salvata sul dispositivo: verrà inviata appena torni online'));
          setTimeout(navigateAfterSave, 1000);
        } else if (response.success && response.data?.id) {
          // Upload pending files to the newly created task
          if (pendingFiles.length > 0) {
            setSuccess(tr('Attività creata, caricamento allegati...'));
            for (const file of pendingFiles) {
              try {
                await apiService.uploadTodoAttachment(response.data.id, file);
              } catch {
                console.error('Failed to upload:', file.name);
              }
            }
          }
          setSuccess(tr('Attività creata con successo'));
          setTimeout(navigateAfterSave, 1000);
        } else if (response.success) {
          setSuccess(tr('Attività creata con successo'));
          setTimeout(navigateAfterSave, 1000);
        }
      }
    } catch {
      setError(isEdit ? tr("Errore nell'aggiornamento dell'attività") : tr("Errore nella creazione dell'attività"));
    } finally {
      setLoading(false);
    }
  };

  if (loadingData) {
    return (
      <div className="todo-form-container pd-page fc-page">
        <div className="fc-loading">{tr('Caricamento...')}</div>
      </div>
    );
  }

  return (
    <div className="todo-form-container pd-page fc-page">
      <button type="button" className="pd-back" onClick={() => navigate(searchParams.get('returnTo') || '/tasks')}>
        ← {tr('Indietro')}
      </button>
      <header className="pd-hero fc-hero">
        <div className="fc-hero-main">
          <span className="fc-hero-icon" aria-hidden>✓</span>
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{tr('Attività')}</span>
              {visitReportId || visitId ? <span className="pd-chip pd-chip-soft">{tr('Incontro')}</span> : null}
              {claimId && <span className="pd-chip pd-chip-soft">{tr('Reclamo')}</span>}
              {companyVisitId && <span className="pd-chip pd-chip-soft">{tr('Incontro fornitore')}</span>}
            </div>
            <h1 className="pd-title">{isEdit ? tr('Modifica attività') : tr('Crea nuova attività')}</h1>
            <p className="pd-subtitle">{title || tr('Cosa va fatto, da chi e entro quando')}</p>
          </div>
        </div>
      </header>

      <DaFareOfflineNotice />
      {error && <div className="fc-alert fc-alert-error">{error}</div>}
      {success && <div className="fc-alert fc-alert-success">{success}</div>}

        <form onSubmit={handleSubmit}>
          <div className="fc-stack">
          <section className="pd-card fc-red">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Cosa fare')}</h3>
          <div className="fc-field">
            <label htmlFor="title">{tr('Azione')} *</label>
            <input
              id="title"
              type="text"
              placeholder={tr("Descrivi l'azione...")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="fc-field">
            <label htmlFor="description">{tr('Descrizione')}</label>
            <textarea
              id="description"
              placeholder={tr('Aggiungi altri dettagli...')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
            />
          </div>

          <TodoUpdatesPanel todoId={isEdit ? editId : null} />
          </section>

          <section className="pd-card fc-spice">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>●</span>{tr('Collegamenti e assegnazione')}</h3>
          {isPersonal && <p className="fc-hint" style={{ margin: '0 0 0.6rem' }}>{tr('Attività personale: solo per te, senza cliente né fornitore.')}</p>}
          <div className="fc-grid">
            <fieldset disabled={isPersonal} className={`df-personal-lock${isPersonal ? ' on' : ''}`}>
            <div className="fc-field">
              <label htmlFor="clientId">{tr('Cliente')}</label>
              <SearchSelect id="clientId" value={clientId} onChange={setClientId} options={clients}
                emptyLabel={tr('Seleziona cliente...')} placeholder={tr('Cerca cliente...')} />
            </div>

            <div className="fc-field">
              <label htmlFor="companyId">{tr('Fornitore')}</label>
              <SearchSelect id="companyId" value={companyId} onChange={setCompanyId} options={companies}
                emptyLabel={tr('Seleziona fornitore...')} placeholder={tr('Cerca fornitore...')} />
            </div>
            <div className="fc-field">
              <label htmlFor="assignedToUserId">{tr('Assegnata a')} *</label>
              <select id="assignedToUserId" value={assignedToUserId} onChange={(e) => setAssignedToUserId(e.target.value)} required>
                <option value="">{tr('Seleziona utente...')}</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            </fieldset>

            <div className="fc-field">
              <label htmlFor="dueDate">{tr('Scadenza')}</label>
              <input id="dueDate" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>
          </section>

          <section className="pd-card fc-sudan">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>★</span>{tr('Priorità e stato')}</h3>
          <div className="fc-grid">
          <div className="fc-field">
            <label>{tr('Priorità')}</label>
            <div className="priority-star-selector">
              {[1, 2, 3].map(n => (
                <span
                  key={n}
                  className={`priority-star${n <= priority ? ' active' : ''}`}
                  onClick={() => setPriority(n)}
                  title={n === 1 ? tr('Bassa') : n === 2 ? tr('Media') : tr('Alta')}
                >
                  {n <= priority ? '\u2605' : '\u2606'}
                </span>
              ))}
              <span className="priority-label">
                {priority === 3 ? tr('Alta') : priority === 2 ? tr('Media') : tr('Bassa')}
              </span>
            </div>
          </div>

          <div className="fc-field">
            <label htmlFor="category">{tr('Categoria')}</label>
            <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="work">{tr('Lavoro')}</option>
              <option value="personal">{tr('Personale')}</option>
              {(user?.name?.includes('Stefano') || user?.name?.includes('Bozzarelli')) && (
                <option value="architectural_lines">Architectural Lines</option>
              )}
            </select>
          </div>

          {isEdit && (
            <div className="fc-field">
              <label htmlFor="status">{tr('Stato')}</label>
              <select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="todo">{tr('Aperta')}</option>
                <option value="done">{tr('Chiusa')}</option>
              </select>
            </div>
          )}
          </div>

          {visitReportId && (
            <div className="fc-alert fc-alert-info">
              {tr('Questa attività è collegata a un report di incontro')}
            </div>
          )}

          {visitId && !visitReportId && (
            <div className="fc-alert fc-alert-info">
              {tr('Questa attività è collegata a un incontro')}
            </div>
          )}

          {claimId && (
            <div className="fc-alert fc-alert-info">
              {tr('Questa attività è collegata a un reclamo')}
            </div>
          )}

          {companyVisitId && (
            <div className="fc-alert fc-alert-info">
              {tr('Questa attività è collegata a un incontro con un fornitore')}
            </div>
          )}

          </section>

          <section className="pd-card fc-aqua">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>⏰</span>{tr('Promemoria e calendario')}</h3>
          <ReminderCalendarFields dueDate={dueDate} reminder={reminder} onReminder={setReminder} calendarId={calendarId} onCalendar={setCalendarId} offline={offline} />
          </section>

          {/* Attachments section - available in both create and edit mode */}
          <section className="pd-card fc-aqua tf-attachments">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>⎘</span>{tr('Allegati')}</h3>

            {/* Drop zone (attachments need the network) */}
            {offline ? (
              <p className="pd-note">{tr('Gli allegati si aggiungono solo online.')}</p>
            ) : (
            <div
              className={`attachment-dropzone ${dragOver ? 'drag-over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFileSelect(e.dataTransfer.files); }}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => handleFileSelect(e.target.files)}
              />
              {uploading ? (
                <span>{tr('Caricamento file in corso...')}</span>
              ) : (
                <span>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: 'middle', marginRight: '8px' }}>
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
                  </svg>
                  {tr('Trascina file qui o clicca per caricare')}
                </span>
              )}
            </div>
            )}

            {/* Pending files (create mode) */}
            {!isEdit && pendingFiles.length > 0 && (
              <div className="attachment-list">
                {pendingFiles.map((file, idx) => (
                  <div key={idx} className="attachment-item">
                    <div className="attachment-info">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
                      </svg>
                      <span className="attachment-name">{file.name}</span>
                      <span className="attachment-size">{formatFileSize(file.size)}</span>
                      <span className="attachment-pending-badge">{tr('Da caricare')}</span>
                    </div>
                    <button
                      type="button"
                      className="attachment-delete"
                      onClick={() => handleRemovePendingFile(idx)}
                      title={tr('Rimuovi')}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Saved attachments (edit mode) */}
            {isEdit && attachments.length > 0 && (
              <div className="attachment-list">
                {attachments.map((att) => (
                  <div key={att.id} className="attachment-item">
                    <div className="attachment-info">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
                      </svg>
                      <span className="attachment-name" onClick={() => handleDownloadAttachment(att.id)} title={tr('Clicca per scaricare')}>
                        {att.filename}
                      </span>
                      <span className="attachment-size">{formatFileSize(att.file_size)}</span>
                    </div>
                    <button
                      type="button"
                      className="attachment-delete"
                      onClick={() => handleDeleteAttachment(att.id, att.filename)}
                      title={tr('Elimina')}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
          </div>

          <div className="fc-actions">
            <button type="button" className="pd-btn" onClick={() => navigate(searchParams.get('returnTo') || '/tasks')} disabled={loading}>
              {tr('Annulla')}
            </button>
            <button type="submit" className="pd-btn pd-btn-primary" disabled={loading}>
              {loading ? (isEdit ? tr('Salvataggio...') : tr('Creazione...')) : (isEdit ? tr('Salva modifiche') : tr('Crea attività'))}
            </button>
          </div>
        </form>
    </div>
  );
};

export default TodoForm;
