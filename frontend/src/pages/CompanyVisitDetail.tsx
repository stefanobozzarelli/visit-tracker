import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink } from '../utils/openSignedLink';
import { config } from '../config';
import { CompanyVisit, CompanyVisitAttachment } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/Visits.css';
import { fmtNum } from '../utils/numberFormat';
import { tr } from '../i18n';
import { useAuth } from '../context/AuthContext';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

const P = '#6F303A';      // Tibetan Red
const SPICE = '#AF6047';  // Spice Route
const SUDAN = '#A46F37';  // Sudan Brown
const TIGER = '#937D64';  // Tiger's Eye
const PALM = '#B0AF6A';   // Palm
const AQUA = '#94CCCF';   // Aqua Splash

const Card: React.FC<{ title: string; accent?: string; icon?: string; wide?: boolean; children: React.ReactNode }> = ({ title, accent, icon, wide, children }) => (
  <section className={`pd-card${wide ? ' pd-card-wide' : ''}`} style={accent ? ({ '--pd-accent': accent } as React.CSSProperties) : undefined}>
    <h3 className="pd-card-title">{icon && <span className="pd-card-icon" aria-hidden>{icon}</span>}{title}</h3>
    {children}
  </section>
);

const Field: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="pd-field">
    <span className="pd-field-label">{label}</span>
    <span className={`pd-field-value${!value || value === '-' ? ' empty' : ''}`} style={{ whiteSpace: 'pre-wrap' }}>{value || '—'}</span>
  </div>
);

export const CompanyVisitDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Supplier details are changed by administrators only (as in the Suppliers page)
  const canEditSuppliers = user?.role === 'admin' || user?.role === 'master_admin';
  const [visit, setVisit] = useState<CompanyVisit | null>(null);
  const [offers, setOffers] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [attachments, setAttachments] = useState<CompanyVisitAttachment[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [uploading, setUploading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);

  const handleDownloadPdf = async () => {
    if (!visit) return;
    setPdfLoading(true);
    try {
      const blob = await apiService.exportCompanyVisitPdf(visit.id);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (visit.company?.name || 'fornitore').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      a.download = `report-${slug}-${Date.now()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(tr('Errore generazione PDF: {msg}', { msg: e?.message || tr('Errore sconosciuto') }));
    } finally {
      setPdfLoading(false);
    }
  };
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 4000); return () => clearTimeout(t); }
  }, [success]);

  useEffect(() => {
    if (error) { const t = setTimeout(() => setError(''), 6000); return () => clearTimeout(t); }
  }, [error]);

  const loadVisit = async () => {
    if (!id) return;
    try {
      const res = await apiService.getCompanyVisitById(id);
      if (res.success && res.data) {
        setVisit(res.data);
        try {
          const offersRes = await apiService.getOffers({ company_visit_id: id });
          if (offersRes.success && offersRes.data) {
            setOffers(Array.isArray(offersRes.data) ? offersRes.data : []);
          }
        } catch {}
        try {
          const tasksRes = await apiService.getTodosByCompanyVisitId(id);
          if (tasksRes.success && tasksRes.data) {
            setTasks(Array.isArray(tasksRes.data) ? tasksRes.data : []);
          }
        } catch {}
        try {
          const usersRes: any = await apiService.getUsers();
          if (usersRes?.success && Array.isArray(usersRes.data)) setUsers(usersRes.data);
        } catch {}
        try {
          const attRes = await apiService.getCompanyVisitAttachments(id);
          if (attRes.success && attRes.data) {
            setAttachments(attRes.data);
          }
        } catch {}
      } else {
        setError(tr('Incontro non trovato'));
      }
    } catch (err) {
      setError(tr('Errore nel caricamento dell\'incontro'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVisit();
  }, [id]);

  // ---- Attachment handlers ----
  const handleUploadAttachment = async (file: File, attachmentType: string = 'post_visit') => {
    if (!id) return;
    setUploading(true);
    try {
      await apiService.uploadCompanyVisitAttachment(id, file, attachmentType);
      setSuccess(tr('Allegato caricato'));
      const attRes = await apiService.getCompanyVisitAttachments(id);
      if (attRes.success && attRes.data) setAttachments(attRes.data);
    } catch {
      setError(tr('Errore nel caricamento dell\'allegato'));
    } finally {
      setUploading(false);
    }
  };

  const handleViewAttachment = (attachmentId: string) => {
    if (!id) return;
    openSignedLink(() => apiService.getCompanyVisitAttachmentLink(id, attachmentId, 'preview'));
  };

  const handleDownloadAttachment = async (attachmentId: string, filename: string) => {
    if (!id) return;
    try {
      const res = await apiService.downloadCompanyVisitAttachment(id, attachmentId);
      if (res.success && res.data?.url) {
        const a = document.createElement('a');
        a.href = res.data.url;
        a.download = filename;
        a.target = '_blank';
        a.click();
      }
    } catch {
      setError(tr('Errore nel download dell\'allegato'));
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!id) return;
    if (!window.confirm(tr('Eliminare questo allegato?'))) return;
    try {
      await apiService.deleteCompanyVisitAttachment(id, attachmentId);
      setAttachments(prev => prev.filter(a => a.id !== attachmentId));
      setSuccess(tr('Allegato eliminato'));
    } catch {
      setError(tr('Errore nell\'eliminazione dell\'allegato'));
    }
  };

  const renderAttachmentSection = (title: string, type: string) => {
    const filtered = attachments.filter((a: any) => (a.attachment_type || 'post_visit') === type);
    return (
      <div className="vd-sub">
        <div className="vd-sub-head"><h4 className="vd-sub-title">{title} ({filtered.length})</h4></div>
        {filtered.length > 0 && (
          <div className="pd-list" style={{ marginBottom: '0.75rem' }}>
            {filtered.map((att: any) => (
              <div key={att.id} className="pd-row pd-row-static">
                <div>
                  <strong>📎 {att.filename}</strong>
                  <small>{att.file_size ? formatFileSize(att.file_size) : ''}</small>
                </div>
                <div className="vd-file-actions">
                  <button className="vd-textbtn" onClick={() => handleViewAttachment(att.id)}>{tr('Apri')}</button>
                  <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => handleDownloadAttachment(att.id, att.filename)}>{tr('Scarica')}</button>
                  <button className="vd-textbtn danger" onClick={() => handleDeleteAttachment(att.id)} title={tr('Elimina')}>✕</button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div
          className={`vd-drop${dragOver ? ' on' : ''}`}
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); Array.from(e.dataTransfer.files).forEach(f => handleUploadAttachment(f, type)); }}
          onClick={() => { const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.onchange = (ev: any) => { const files = ev.target?.files; if (files) Array.from(files).forEach((f: any) => handleUploadAttachment(f, type)); }; input.click(); }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <span>{uploading ? tr('Caricamento in corso...') : tr('Trascina qui i file o clicca per caricarli')}</span>
        </div>
      </div>
    );
  };

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center' }}>{tr('Caricamento...')}</div>;
  if (!visit) return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--pantone-spice-route)' }}>{tr('Non trovato')}</div>;

  const v: any = visit;
  const statusTone: Record<string, { cls: string; label: string }> = {
    scheduled: { cls: 'pause', label: 'Programmato' },
    completed: { cls: 'ok', label: 'Completato' },
    cancelled: { cls: 'stop', label: 'Annullato' },
  };
  const st = statusTone[visit.status] || statusTone.scheduled;
  let internalNames = '';
  try {
    const ids: string[] = visit.participants_user_ids ? JSON.parse(visit.participants_user_ids) : [];
    internalNames = ids.map(uid => users.find(u => u.id === uid)?.name || '').filter(Boolean).join(', ');
  } catch {}
  const meetingLabel = visit.meeting_type === 'call' ? '📞 ' + tr('Chiamata') : visit.meeting_type === 'video_call' ? '📹 ' + tr('Videochiamata') : '🏢 ' + tr('Di persona');
  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="pd-page vd-page">
      <button className="pd-back" onClick={() => navigate('/company-visits')}>{tr('← Torna agli incontri con i fornitori')}</button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main vd-hero-id">
          <div className="pd-hero-avatar" aria-hidden>{(visit.company?.name || '?').charAt(0)}</div>
          <div style={{ minWidth: 0 }}>
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{formatDate(visit.date)}</span>
              <span className={`pd-status ${st.cls}`}><i />{tr(st.label)}</span>
              <span className="pd-chip">{meetingLabel}</span>
              {v.zone && <span className="pd-chip pd-chip-soft">{v.zone}</span>}
            </div>
            <h1 className="pd-title">{visit.company?.name || tr('Incontro con il fornitore')}</h1>
            <p className="pd-subtitle">{[tr('Incontro con il fornitore'), visit.subject].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="vd-actions">
          <button className="pd-btn pd-btn-sm" onClick={handleDownloadPdf} disabled={pdfLoading} title={tr('Scarica il report PDF di questa visita')}>
            {pdfLoading ? '⏳…' : '📄 PDF'}
          </button>
          <button className="pd-btn pd-btn-sm" onClick={() => navigate(`/todos/new?companyVisitId=${id}&companyId=${visit.company_id}&returnTo=/company-visits/${id}`)}>{tr('+ Attività')}</button>
          <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/company-visits/${visit.id}/edit`)}>{tr('Modifica')}</button>
        </div>
      </header>

      {error && <div className="vd-alert err">{error}</div>}
      {success && <div className="vd-alert ok">{success}</div>}

      {/* Key figures */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent(P)}>
          <span>{tr('Data')}</span>
          <strong>{formatDate(visit.date)}</strong>
        </div>
        <div className="pd-kpi" style={accent(TIGER)}>
          <span>{tr('Allegati')}</span>
          <strong>{attachments.length}</strong>
        </div>
        <div className="pd-kpi" style={accent(PALM)}>
          <span>{tr('Attività')}</span>
          <strong>{tasks.length}</strong>
        </div>
        <div className="pd-kpi" style={accent(AQUA)}>
          <span>{tr('Offerte')}</span>
          <strong>{offers.length}</strong>
        </div>
      </div>

      <div className="pd-grid">
        <Card title={tr('Dettagli incontro')} accent={P} icon="◆">
          <div className="pd-fields">
            <div className="pd-field">
              <span className="pd-field-label">{tr('Fornitore')}</span>
              <span className="pd-field-value" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <span>{visit.company?.name || '—'}</span>
                {canEditSuppliers && visit.company_id && (
                  <button
                    type="button"
                    className="pd-btn pd-btn-sm"
                    onClick={() => navigate(`/companies?edit=${visit.company_id}&back=${encodeURIComponent('/company-visits')}&focus=${id}`)}
                    title={tr('Modifica anagrafica fornitore')}
                  >
                    ✎ {tr('Modifica anagrafica')}
                  </button>
                )}
              </span>
            </div>
            <Field label={tr('Data')} value={formatDate(visit.date)} />
            <Field label={tr('Tipo di incontro')} value={meetingLabel} />
            <Field label={tr('Zona / Area commerciale')} value={v.zone || ''} />
            {visit.created_by_user?.name && <Field label={tr('Creato da')} value={visit.created_by_user.name} />}
          </div>
        </Card>

        <Card title={tr('Partecipanti')} accent={SPICE} icon="●">
          <div className="pd-fields">
            <Field label={tr('Partecipanti - Interni')} value={internalNames} />
            <Field label={tr('Partecipanti - Esterni')} value={visit.participants_external || ''} />
          </div>
        </Card>

        {visit.preparation && (
          <Card title={tr('Preparazione / Note pre-incontro')} accent={SUDAN} icon="✎" wide>
            <p className="pd-note">{visit.preparation}</p>
          </Card>
        )}
      </div>

      {/* Report */}
      <section className="pd-panel" style={accent(P)}>
        <div className="vd-report-head">
          <div className="vd-report-id">
            <div className="vd-avatar">{(visit.company?.name || '?').charAt(0)}</div>
            <div style={{ minWidth: 0 }}>
              <div className="vd-report-company">{tr('Report')} · {visit.company?.name}</div>
              <h2 className="vd-report-title">{visit.subject || '-'}</h2>
            </div>
          </div>
        </div>
        <div className="vd-text-box">
          {visit.report
            ? <p className="vd-prose">{visit.report}</p>
            : <p className="pd-empty">{tr('Nessun report ancora scritto. Clicca Modifica per aggiungerlo.')}</p>}
        </div>
      </section>

      {/* Attachments */}
      <section className="pd-panel" style={accent(TIGER)}>
        <div className="pd-panel-head"><h2>{tr('Allegati')} ({attachments.length})</h2></div>
        {renderAttachmentSection(tr('Allegati pre-incontro'), 'pre_visit')}
        {renderAttachmentSection(tr('Allegati post-incontro'), 'post_visit')}
      </section>

      {/* Offers section */}
      <section className="pd-panel" style={accent(AQUA)}>
        <div className="pd-panel-head">
          <h2>{tr('Offerte ({n})', { n: offers.length })}</h2>
          <button
            onClick={() => navigate(`/offers/new?companyVisitId=${id}&companyId=${visit.company_id}`)}
            className="pd-btn pd-btn-primary pd-btn-sm"
          >
            {tr('+ Nuova offerta')}
          </button>
        </div>
        {offers.length > 0 ? (
          <div className="pd-list">
            {offers.map((offer: any) => (
              <button key={offer.id} className="pd-row" onClick={() => navigate(`/offers/${offer.id}`)}>
                <div>
                  <strong>{offer.company?.name || tr('Fornitore')} · {new Date(offer.offer_date).toLocaleDateString('it-IT')}</strong>
                  <small>{tr('Stato')}: {offer.status || 'draft'} · {tr('Articoli')}: {offer.items?.length || 0}</small>
                </div>
                <span className="pd-row-amount">
                  {offer.total_amount != null ? `${offer.currency || '€'} ${fmtNum(offer.total_amount, { minimumFractionDigits: 2 })}` : '-'}
                  <span className="pd-row-go">{tr('Apri')} →</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="pd-empty">{tr('Nessuna offerta collegata a questo incontro.')}</p>
        )}
      </section>

      {/* Tasks section */}
      <section className="pd-panel" style={accent(PALM)}>
        <div className="pd-panel-head">
          <h2>{tr('Attività ({n})', { n: tasks.length })}</h2>
          <button
            onClick={() => navigate(`/todos/new?companyVisitId=${id}&companyId=${visit.company_id}&returnTo=/company-visits/${id}`)}
            className="pd-btn pd-btn-primary pd-btn-sm"
          >
            {tr('+ Nuova attività')}
          </button>
        </div>
        {tasks.length > 0 ? (
          <div className="vd-table-wrap">
            <table className="vd-table">
              <thead>
                <tr>
                  <th>{tr('Attività')}</th>
                  <th>{tr('Assegnata a')}</th>
                  <th>{tr('Scadenza')}</th>
                  <th>{tr('Priorità')}</th>
                  <th>{tr('Stato')}</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t: any) => {
                  const isOverdue = t.due_date && new Date(t.due_date) < new Date() && t.status !== 'done';
                  const statusCls: Record<string, string> = { todo: 'pause', in_progress: 'stop', done: 'ok' };
                  return (
                    <tr key={t.id}
                      onDoubleClick={() => navigate(`/tasks?highlight=${t.id}`)}
                      title={tr('Doppio clic per vedere nella lista attività')}
                    >
                      <td className={`vd-task-title${isOverdue ? ' overdue' : ''}`}>{t.title}</td>
                      <td>{t.assigned_to_user?.name || '-'}</td>
                      <td className={isOverdue ? 'vd-overdue' : undefined} style={{ whiteSpace: 'nowrap' }}>{t.due_date ? formatDate(t.due_date) : '-'}</td>
                      <td style={{ color: SUDAN, whiteSpace: 'nowrap' }}>{'★'.repeat(t.priority || 1)}{'☆'.repeat(3 - (t.priority || 1))}</td>
                      <td>
                        <span className={`pd-status ${statusCls[t.status] || ''}`} style={{ whiteSpace: 'nowrap' }}><i />
                          {t.status === 'in_progress' ? tr('In corso') : t.status === 'done' ? tr('Fatta') : tr('Da fare')}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="pd-empty">{tr('Nessuna attività collegata a questo incontro.')}</p>
        )}
      </section>

    </div>
  );
};

export default CompanyVisitDetail;
