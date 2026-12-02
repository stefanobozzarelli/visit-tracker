import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Company, User, CompanyVisitAttachment, TodoItem } from '../types';
import '../styles/CrudPages.css';
import '../styles/CompanyVisits.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/FormChrome.css';
import '../styles/VisitForms.css';
import { MeetingTypeChoice, VisitStatusChoice } from '../components/VisitChoices';
import { tr } from '../i18n';

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'completed';
const TASK_STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  todo: { label: 'Da fare', color: '#87592A' },
  in_progress: { label: 'In corso', color: '#6F303A' },
  waiting: { label: 'In attesa', color: '#6e6e73' },
  done: { label: 'Completata', color: '#5F6330' },
};

const CVTaskStatusPill: React.FC<{
  task: TodoItem;
  onStatusChange: (taskId: string, newStatus: string) => void;
}> = ({ task, onStatusChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const status = task.status === 'done' ? 'done' : (task.status in TASK_STATUS_CONFIG ? task.status : 'todo');

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (open && ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const cfg = TASK_STATUS_CONFIG[status] || TASK_STATUS_CONFIG.todo;

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className={`task-status-pill status-${status === 'done' ? 'completed' : status}`}
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
      >
        <span className="status-dot" style={{ backgroundColor: cfg.color }} />
        {tr(cfg.label)}
      </button>
      {open && (
        <div className="task-status-dropdown">
          {Object.entries(TASK_STATUS_CONFIG).map(([key, val]) => (
            <button
              key={key}
              type="button"
              className={`task-status-option${key === status ? ' selected' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                onStatusChange(task.id, key);
                setOpen(false);
              }}
            >
              <span className="status-dot" style={{ backgroundColor: val.color }} />
              {tr(val.label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

export const CompanyVisitForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get('returnTo');
  const { user } = useAuth();

  // Data
  const [companies, setCompanies] = useState<Company[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);

  // Form state
  const [companyId, setCompanyId] = useState(searchParams.get('companyId') || '');
  const [date, setDate] = useState('');
  const [subject, setSubject] = useState('');
  const [status, setStatus] = useState<string>('scheduled');
  const [meetingType, setMeetingType] = useState<string>('in_person');
  const [zone, setZone] = useState('');
  const [userAreaCountries, setUserAreaCountries] = useState<string[]>([]);
  const [participantsUserIds, setParticipantsUserIds] = useState<string[]>([]);
  const [participantsExternal, setParticipantsExternal] = useState('');
  const [report, setReport] = useState('');
  const [preparation, setPreparation] = useState('');

  // Attachments
  const [attachments, setAttachments] = useState<CompanyVisitAttachment[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tasks
  const [existingTasks, setExistingTasks] = useState<TodoItem[]>([]);

  // UI
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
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

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);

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
          setAllUsers(r.data.sort((a: User, b: User) => a.name.localeCompare(b.name)));
        }
      } catch {}

      // Load user's assigned countries (for the zone selector)
      try {
        const r = await apiService.getMyAreas();
        if (r.success && r.data) {
          setUserAreaCountries(r.data.countries || []);
        }
      } catch {}

      // Load company visit in edit mode
      if (isEdit && id) {
        try {
          const r = await apiService.getCompanyVisitById(id);
          if (r.success && r.data) {
            const visit = r.data;
            setCompanyId(visit.company_id);
            setDate(visit.date ? visit.date.substring(0, 10) : '');
            setSubject(visit.subject || '');
            setStatus(visit.status || 'scheduled');
            setMeetingType(visit.meeting_type || 'in_person');
            setZone(visit.zone || '');
            setReport(visit.report || '');
            setPreparation(visit.preparation || '');
            setParticipantsExternal(visit.participants_external || '');

            // Parse participants_user_ids from JSON string
            if (visit.participants_user_ids) {
              try {
                const parsed = JSON.parse(visit.participants_user_ids);
                if (Array.isArray(parsed)) {
                  setParticipantsUserIds(parsed);
                }
              } catch {
                setParticipantsUserIds([]);
              }
            }
          }
        } catch {
          setError(tr('Errore nel caricamento dell\'incontro con il fornitore'));
        }

        // Load attachments
        try {
          const attRes = await apiService.getCompanyVisitAttachments(id);
          if (attRes.success && attRes.data) {
            setAttachments(attRes.data);
          }
        } catch {}

        // Load tasks linked to this company visit
        try {
          const taskRes = await apiService.getTodosByCompanyVisitId(id);
          if (taskRes.success && taskRes.data) {
            setExistingTasks(taskRes.data);
          }
        } catch {}
      }
    } finally {
      setLoading(false);
    }
  };

  // Countries for the zone selector
  const isAdminLevel = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';
  const zoneCountries = useMemo(() => {
    const set = new Set<string>();
    for (const c of userAreaCountries) set.add(c);
    if (isAdminLevel) {
      ['China', 'South Korea', 'Japan', 'Taiwan', 'Hong Kong', 'Singapore', 'Thailand', 'Vietnam', 'Malaysia', 'Indonesia', 'Philippines', 'India', 'Cambodia', 'Myanmar', 'Laos', 'Australia', 'New Zealand', 'Mongolia', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Pakistan', 'UAE', 'Saudi Arabia', 'Qatar', 'Bahrain', 'Kuwait', 'Oman', 'Italy', 'USA', 'UK', 'Germany', 'France', 'Spain', 'Brazil', 'Mexico', 'Canada', 'Russia', 'Turkey'].forEach(c => set.add(c));
    }
    if (zone && !set.has(zone)) set.add(zone);
    return Array.from(set).sort();
  }, [userAreaCountries, zone, isAdminLevel]);

  // ---- Participants toggle ----
  const toggleParticipant = (userId: string) => {
    setParticipantsUserIds(prev =>
      prev.includes(userId)
        ? prev.filter(uid => uid !== userId)
        : [...prev, userId]
    );
  };

  // ---- Attachments ----
  const handleFileSelect = async (files: FileList | null) => {
    if (!files) return;

    if (isEdit && id) {
      // Edit mode: upload immediately
      setUploading(true);
      setError('');
      try {
        for (let i = 0; i < files.length; i++) {
          await apiService.uploadCompanyVisitAttachment(id, files[i]);
        }
        const attRes = await apiService.getCompanyVisitAttachments(id);
        if (attRes.success && attRes.data) {
          setAttachments(attRes.data);
        }
        setSuccess(tr('File caricato correttamente'));
      } catch {
        setError(tr('Errore nel caricamento del file'));
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } else {
      // Create mode: queue files for upload after creation
      const newFiles = Array.from(files);
      setPendingFiles(prev => [...prev, ...newFiles]);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemovePendingFile = (index: number) => {
    setPendingFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleDeleteAttachment = async (attachmentId: string, filename: string) => {
    if (!id) return;
    if (!window.confirm(tr('Eliminare "{name}"?', { name: filename }))) return;
    try {
      await apiService.deleteCompanyVisitAttachment(id, attachmentId);
      setAttachments(prev => prev.filter(a => a.id !== attachmentId));
      setSuccess(tr('Allegato eliminato'));
    } catch {
      setError(tr('Errore nell\'eliminazione dell\'allegato'));
    }
  };

  const handleDownloadAttachment = async (attachmentId: string) => {
    if (!id) return;
    try {
      const res = await apiService.downloadCompanyVisitAttachment(id, attachmentId);
      if (res.success && res.data?.url) {
        window.open(res.data.url, '_blank');
      }
    } catch {
      setError(tr('Errore nel download dell\'allegato'));
    }
  };

  // ---- Submit ----
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const payload = {
        companyId,
        date,
        subject,
        report: report || undefined,
        preparation: preparation || undefined,
        participantsUserIds: participantsUserIds.length > 0 ? participantsUserIds : undefined,
        participantsExternal: participantsExternal || undefined,
        status,
        meeting_type: meetingType,
        zone: zone || undefined,
      };

      if (isEdit && id) {
        const res = await apiService.updateCompanyVisit(id, payload);
        if (res.success) {
          setSuccess(tr('Incontro con il fornitore aggiornato'));
          navigate(returnTo || '/company-visits');
        } else {
          setError(res.error || tr('Errore nell\'aggiornamento dell\'incontro con il fornitore'));
        }
      } else {
        const res = await apiService.createCompanyVisit(payload);
        if (res.success && res.data) {
          // Upload pending files to the newly created visit
          if (pendingFiles.length > 0) {
            const newId = res.data.id;
            for (const file of pendingFiles) {
              try {
                await apiService.uploadCompanyVisitAttachment(newId, file);
              } catch {
                console.error('Failed to upload:', file.name);
              }
            }
          }
          setSuccess(tr('Incontro con il fornitore creato'));
          navigate(returnTo || '/company-visits');
        } else {
          setError(res.error || tr('Errore nella creazione dell\'incontro con il fornitore'));
        }
      }
    } catch (err: any) {
      // Extract actual server error message from axios error
      const serverError = err?.response?.data?.error;
      const message = serverError || err?.message || tr('Errore nel salvataggio dell\'incontro con il fornitore');
      setError(message);
      console.error('CompanyVisitForm submit error:', err?.response?.data || err);
    } finally {
      setSubmitting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="cv-form-page pd-page fc-page vx-page"><div className="fc-loading">{tr('Caricamento...')}</div></div>;
  }

  return (
    <div className="cv-form-page pd-page fc-page vx-page">
      <button type="button" className="pd-back" onClick={() => navigate(-1)}>
        &larr; {tr('Indietro')}
      </button>
      <header className="pd-hero fc-hero">
        <div className="fc-hero-main">
          <span className="fc-hero-icon" aria-hidden>⌂</span>
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{tr('Incontro fornitore')}</span>
              {zone && <span className="pd-chip">{zone}</span>}
            </div>
            <h1 className="pd-title">{isEdit ? tr('Modifica incontro con il fornitore') : tr('Nuovo incontro con il fornitore')}</h1>
            <p className="pd-subtitle">
              {companies.find(c => c.id === companyId)?.name || tr('Fornitore, oggetto, partecipanti e report')}
            </p>
          </div>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="fc-alert fc-alert-error">{error}</div>}
      {success && <div className="fc-alert fc-alert-success">{success}</div>}

      <div>
        <form onSubmit={handleSubmit}>
          <section className="pd-card fc-red vx-box">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Dati dell\'incontro')}</h3>
            <div className="form-group">
              <label>{tr('Fornitore')} *</label>
              <div className="vx-rephead">
                <div className="vx-avatar">{(companies.find(c => c.id === companyId)?.name || '?').charAt(0)}</div>
                <select value={companyId} onChange={e => setCompanyId(e.target.value)} required>
                  <option value="">{tr('Seleziona un fornitore')}</option>
                  {companies.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>{tr('Oggetto')} *</label>
              <input
                type="text"
                className="vx-title"
                value={subject}
                onChange={e => setSubject(e.target.value)}
                placeholder={tr('Di cosa si è parlato in questo incontro?')}
                required
              />
            </div>

            <div className="vx-grid">
              <div className="form-group">
                <label>{tr('Data')} *</label>
                <input
                  type="date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label>{tr('Zona / Area commerciale')}</label>
                <select value={zone} onChange={e => setZone(e.target.value)}>
                  <option value="">{tr('Nessuna zona (tutte le aree)')}</option>
                  {zoneCountries.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>{tr('Tipo di incontro')}</label>
              <MeetingTypeChoice value={meetingType} onChange={setMeetingType} />
            </div>

            <div className="form-group">
              <label>{tr('Stato')}</label>
              <VisitStatusChoice value={status} onChange={setStatus} />
            </div>

            {/* Internal Participants */}
            <div className="form-group">
              <label>{tr('Partecipanti - Interni')}</label>
              <div className="cv-participants-checkboxes">
                {allUsers.map(u => (
                  <label key={u.id} className="cv-participant-checkbox">
                    <input
                      type="checkbox"
                      checked={participantsUserIds.includes(u.id)}
                      onChange={() => toggleParticipant(u.id)}
                    />
                    <span>{u.name}</span>
                  </label>
                ))}
                {allUsers.length === 0 && (
                  <span style={{ fontSize: '0.813rem', color: 'var(--color-text-tertiary)' }}>
                    {tr('Nessun utente disponibile')}
                  </span>
                )}
              </div>
            </div>

            {/* External Participants */}
            <div className="form-group">
              <label>{tr('Partecipanti - Esterni')}</label>
              <input
                type="text"
                value={participantsExternal}
                onChange={e => setParticipantsExternal(e.target.value)}
                placeholder={tr('Nomi delle persone del fornitore...')}
              />
            </div>

            <details className="vx-details" open={!!preparation || undefined}>
              <summary>{tr('Preparazione / note pre-incontro')} <small>{tr('facoltativo')}</small></summary>
              <div className="vx-details-body">
                <div className="form-group">
                  <textarea
                    value={preparation}
                    onChange={e => setPreparation(e.target.value)}
                    rows={4}
                    placeholder={tr('Argomenti da discutere, domande da fare, materiali da portare...')}
                  />
                </div>
              </div>
            </details>
          </section>

          <section className="pd-card fc-spice vx-box">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Report')}</h3>
          <div className="form-group">
            <label>{tr('Testo del report')}</label>
            <textarea
              className="vx-report-text"
              value={report}
              onChange={e => setReport(e.target.value)}
              rows={10}
              placeholder={tr('Scrivi liberamente. Usa - per gli elenchi puntati.')}
            />
          </div>

          {/* ---- Attachments Section ---- */}
          <div className="cv-attachments-section">
            <label>{tr('Allegati')}</label>

            {/* Drop zone */}
            <div
              className={`cv-attachment-dropzone ${dragOver ? 'drag-over' : ''}`}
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
                <span>{tr('Caricamento in corso...')}</span>
              ) : (
                <span>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: 'middle', marginRight: '8px' }}>
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  {tr('Trascina qui i file o clicca per caricarli')}
                </span>
              )}
            </div>

            {/* Pending files (create mode) */}
            {!isEdit && pendingFiles.length > 0 && (
              <div className="cv-attachment-list">
                {pendingFiles.map((file, idx) => (
                  <div key={idx} className="cv-attachment-item">
                    <div className="attachment-info">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                      </svg>
                      <span className="attachment-name">{file.name}</span>
                      <span className="attachment-size">{formatFileSize(file.size)}</span>
                      <span className="attachment-pending-badge">{tr('In attesa di caricamento')}</span>
                    </div>
                    <button
                      type="button"
                      className="attachment-delete"
                      onClick={() => handleRemovePendingFile(idx)}
                      title={tr('Rimuovi')}
                    >
                      &times;
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Saved attachments (edit mode) */}
            {isEdit && attachments.length > 0 && (
              <div className="cv-attachment-list">
                {attachments.map((att) => (
                  <div key={att.id} className="cv-attachment-item">
                    <div className="attachment-info">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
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
                      &times;
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          </section>

          {/* ---- Tasks Section ---- */}
          <section className="cv-tasks-section pd-card fc-sudan vx-box">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✓</span>{tr('Attività')}</h3>

            {/* Existing tasks linked to this company visit */}
            {isEdit && existingTasks.length > 0 && (
              <div className="cv-existing-tasks vx-table-wrap">
                <table className="claim-existing-tasks-table vx-mini-table">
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
                      const cfg = TASK_STATUS_CONFIG[t.status] || TASK_STATUS_CONFIG.todo;
                      return (
                        <tr key={t.id}>
                          <td
                            className="vx-mini-link"
                            style={{ cursor: 'pointer' }}
                            onClick={() => navigate(`/tasks?highlight=${t.id}`)}
                          >
                            {t.title}
                          </td>
                          <td>{t.assigned_to_user?.name || '-'}</td>
                          <td>{t.due_date ? formatDate(t.due_date) : '-'}</td>
                          <td>
                            <CVTaskStatusPill
                              task={t}
                              onStatusChange={async (taskId, newStatus) => {
                                try {
                                  await apiService.updateTodo(taskId, { status: newStatus });
                                  setExistingTasks(prev => prev.map(task =>
                                    task.id === taskId ? { ...task, status: newStatus as any } : task
                                  ));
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

            {/* Button to create task */}
            {isEdit && id && (
              <button
                type="button"
                className="vx-ghost"
                onClick={() => navigate(`/todos/new?companyId=${companyId}&companyVisitId=${id}`)}
              >
                {tr('+ Aggiungi attività')}
              </button>
            )}
            {!isEdit && (
              <p className="fc-empty">
                {tr('Salva prima l\'incontro con il fornitore, poi potrai creare le attività.')}
              </p>
            )}
          </section>

          {/* Form actions */}
          <div className="vx-actionbar">
            <div className="vx-actionbar-inner">
              <button type="button" className="pd-btn" onClick={() => navigate(-1)}>
                {tr('Annulla')}
              </button>
              <button type="submit" className="pd-btn pd-btn-primary" disabled={submitting}>
                {submitting ? tr('Salvataggio...') : isEdit ? tr('Aggiorna incontro') : tr('Crea incontro')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CompanyVisitForm;
