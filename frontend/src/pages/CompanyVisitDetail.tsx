import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink } from '../utils/openSignedLink';
import { config } from '../config';
import { CompanyVisit, CompanyVisitAttachment } from '../types';
import '../styles/CrudPages.css';
import '../styles/VisitForms.css';
import { fmtNum } from '../utils/numberFormat';
import { tr } from '../i18n';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

export const CompanyVisitDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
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
      <div style={{ marginTop: '1.25rem', paddingTop: '1.1rem', borderTop: '1px solid var(--color-border)' }}>
        <div className="vx-label">{title} ({filtered.length})</div>
        {filtered.length > 0 && (
          <div style={{ marginBottom: '0.75rem' }}>
            {filtered.map((att: any) => (
              <div key={att.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '15px', padding: '0.5rem 0', borderBottom: '1px solid var(--color-border)' }}>
                <span>📎</span>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{att.filename}</span>
                <span style={{ color: 'var(--color-text-tertiary)', fontSize: '13px', whiteSpace: 'nowrap' }}>{att.file_size ? formatFileSize(att.file_size) : ''}</span>
                <button className="vx-btn vx-sm" onClick={() => handleViewAttachment(att.id)}>{tr('Apri')}</button>
                <button className="vx-btn vx-sm vx-primary" onClick={() => handleDownloadAttachment(att.id, att.filename)}>{tr('Scarica')}</button>
                <button className="vx-link-danger" style={{ marginLeft: 0 }} onClick={() => handleDeleteAttachment(att.id)} title={tr('Elimina')}>✕</button>
              </div>
            ))}
          </div>
        )}
        <div
          className={`cv-attachment-dropzone ${dragOver ? 'drag-over' : ''}`}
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
  if (!visit) return <div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>{tr('Non trovato')}</div>;

  const v: any = visit;
  const statusTone: Record<string, { color: string; bg: string; label: string }> = {
    scheduled: { color: '#87592a', bg: 'rgba(164, 111, 55, 0.14)', label: 'Programmato' },
    completed: { color: 'var(--color-success)', bg: 'rgba(122, 126, 58, 0.13)', label: 'Completato' },
    cancelled: { color: 'var(--color-error)', bg: 'rgba(175, 96, 71, 0.12)', label: 'Annullato' },
  };
  const st = statusTone[visit.status] || statusTone.scheduled;
  let internalNames = '';
  try {
    const ids: string[] = visit.participants_user_ids ? JSON.parse(visit.participants_user_ids) : [];
    internalNames = ids.map(uid => users.find(u => u.id === uid)?.name || '').filter(Boolean).join(', ');
  } catch {}

  return (
    <div className="vx-page vx-detail">
      <button className="vx-back" onClick={() => navigate('/company-visits')}>{tr('← Torna agli incontri con i fornitori')}</button>
      <div className="vx-head">
        <div>
          <h1>{visit.company?.name || tr('Incontro con il fornitore')}</h1>
          <div className="vx-sub">{tr('Incontro con il fornitore')} · {formatDate(visit.date)}</div>
        </div>
        <div className="vx-head-actions">
          <button className="vx-btn" onClick={handleDownloadPdf} disabled={pdfLoading} title={tr('Scarica il report PDF di questa visita')}>
            {pdfLoading ? '⏳…' : '📄 PDF'}
          </button>
          <button className="vx-btn" onClick={() => navigate(`/todos/new?companyVisitId=${id}&companyId=${visit.company_id}&returnTo=/company-visits/${id}`)}>{tr('+ Attività')}</button>
          <button className="vx-btn vx-primary" onClick={() => navigate(`/company-visits/${visit.id}/edit`)}>{tr('Modifica')}</button>
        </div>
      </div>

      {error && <div style={{ padding: '0.75rem 1rem', background: '#fdecea', color: '#c00', borderRadius: '10px', marginBottom: '1rem', fontSize: '15px' }}>{error}</div>}
      {success && <div style={{ padding: '0.75rem 1rem', background: '#eaf6ec', color: '#2e7d32', borderRadius: '10px', marginBottom: '1rem', fontSize: '15px' }}>{success}</div>}

      <div className="vx-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <div className="vx-avatar">{(visit.company?.name || '?').charAt(0)}</div>
            <div className="vx-value" style={{ fontWeight: 600 }}>{visit.company?.name || '-'}</div>
          </div>
          <span className="vx-pill" style={{ color: st.color, background: st.bg }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor' }} />
            {tr(st.label)}
          </span>
        </div>
        <div className="vx-facts">
          <div><div className="vx-label">{tr('Data')}</div><p className="vx-value">{formatDate(visit.date)}</p></div>
          <div><div className="vx-label">{tr('Tipo di incontro')}</div><p className="vx-value">{visit.meeting_type === 'call' ? '📞 ' + tr('Chiamata') : visit.meeting_type === 'video_call' ? '📹 ' + tr('Videochiamata') : '🏢 ' + tr('Di persona')}</p></div>
          {v.zone && <div><div className="vx-label">{tr('Zona / Area commerciale')}</div><p className="vx-value">{v.zone}</p></div>}
          {visit.created_by_user?.name && <div><div className="vx-label">{tr('Creato da')}</div><p className="vx-value">{visit.created_by_user.name}</p></div>}
          {internalNames && <div><div className="vx-label">{tr('Partecipanti - Interni')}</div><p className="vx-value">{internalNames}</p></div>}
          {visit.participants_external && <div><div className="vx-label">{tr('Partecipanti - Esterni')}</div><p className="vx-value" style={{ whiteSpace: 'pre-wrap' }}>{visit.participants_external}</p></div>}
        </div>
      </div>

      {visit.preparation && (
        <div className="vx-card">
          <div className="vx-label">{tr('Preparazione / Note pre-incontro')}</div>
          <p className="vx-prose" style={{ color: 'var(--color-text-secondary)' }}>{visit.preparation}</p>
        </div>
      )}

      <div className="vx-section"><h2>{tr('Report')}</h2></div>
      <div className="vx-card vx-report">
        <h3 className="vx-report-title">{visit.subject || '-'}</h3>
        <div className="vx-report-company" style={{ marginBottom: '1rem' }}>{visit.company?.name}</div>
        {visit.report
          ? <p className="vx-prose">{visit.report}</p>
          : <p style={{ color: 'var(--color-text-tertiary)', fontSize: '16px', margin: 0 }}>{tr('Nessun report ancora scritto. Clicca Modifica per aggiungerlo.')}</p>}
        {renderAttachmentSection(tr('Allegati pre-incontro'), 'pre_visit')}
        {renderAttachmentSection(tr('Allegati post-incontro'), 'post_visit')}
      </div>

      {/* Offers section */}
      <div style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0 }}>{tr('Offerte ({n})', { n: offers.length })}</h2>
          <button
            onClick={() => navigate(`/offers/new?companyVisitId=${id}&companyId=${visit.company_id}`)}
            style={{ padding: '0.4rem 0.8rem', background: 'var(--color-info)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.85rem', whiteSpace: 'nowrap' }}
          >
            {tr('+ Nuova offerta')}
          </button>
        </div>
        {offers.length > 0 ? (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {offers.map((offer: any) => (
              <div
                key={offer.id}
                style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '1rem', cursor: 'pointer', transition: 'box-shadow 0.2s' }}
                onClick={() => navigate(`/offers/${offer.id}`)}
                onMouseEnter={(e) => (e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)')}
                onMouseLeave={(e) => (e.currentTarget.style.boxShadow = 'none')}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <p style={{ margin: 0, fontWeight: '600', fontSize: '0.9rem' }}>
                      {offer.company?.name || tr('Fornitore')} - {new Date(offer.offer_date).toLocaleDateString('it-IT')}
                    </p>
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#666' }}>
                      {tr('Stato')}: {offer.status || 'draft'} | {tr('Articoli')}: {offer.items?.length || 0}
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontWeight: 'bold', color: '#007aff' }}>
                      {offer.total_amount != null ? `${offer.currency || '\u20AC'} ${fmtNum(offer.total_amount, { minimumFractionDigits: 2 })}` : '-'}
                    </span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--color-info)', fontWeight: '600' }}>{tr('Apri')} →</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ color: '#888', fontSize: '0.875rem' }}>{tr('Nessuna offerta collegata a questo incontro.')}</p>
        )}
      </div>

      {/* Tasks section */}
      <div className="vx-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.125rem' }}>{tr('Attività ({n})', { n: tasks.length })}</h2>
          <button
            onClick={() => navigate(`/todos/new?companyVisitId=${id}&companyId=${visit.company_id}&returnTo=/company-visits/${id}`)}
            style={{ padding: '0.4rem 0.8rem', background: 'var(--color-info, #3C6B94)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.85rem' }}
          >
            {tr('+ Nuova attività')}
          </button>
        </div>
        {tasks.length > 0 ? (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '2px solid #e0e0e0' }}>{tr('Attività')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '2px solid #e0e0e0' }}>{tr('Assegnata a')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '2px solid #e0e0e0' }}>{tr('Scadenza')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '2px solid #e0e0e0' }}>{tr('Priorità')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '2px solid #e0e0e0' }}>{tr('Stato')}</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t: any) => {
                const isOverdue = t.due_date && new Date(t.due_date) < new Date() && t.status !== 'done';
                const statusColors: Record<string, string> = { todo: '#A46F37', in_progress: '#3C6B94', done: '#7A7E3A' };
                return (
                  <tr key={t.id}
                    style={{ borderBottom: '1px solid #eee', cursor: 'pointer' }}
                    onDoubleClick={() => navigate(`/tasks?highlight=${t.id}`)}
                    title={tr('Doppio clic per vedere nella lista attività')}
                  >
                    <td style={{ padding: '0.5rem 0.75rem', color: isOverdue ? '#c00' : 'var(--color-info, #3C6B94)', fontWeight: 500 }}>{t.title}</td>
                    <td style={{ padding: '0.5rem 0.75rem' }}>{t.assigned_to_user?.name || '-'}</td>
                    <td style={{ padding: '0.5rem 0.75rem', color: isOverdue ? '#c00' : undefined }}>{t.due_date ? formatDate(t.due_date) : '-'}</td>
                    <td style={{ padding: '0.5rem 0.75rem', color: '#D4A017' }}>{'★'.repeat(t.priority || 1)}{'☆'.repeat(3 - (t.priority || 1))}</td>
                    <td style={{ padding: '0.5rem 0.75rem' }}>
                      <span style={{ padding: '0.15rem 0.5rem', borderRadius: '9999px', fontSize: '0.7rem', fontWeight: 600, background: `${statusColors[t.status] || '#888'}20`, color: statusColors[t.status] || '#888' }}>
                        {t.status === 'in_progress' ? tr('In corso') : t.status === 'done' ? tr('Fatta') : tr('Da fare')}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p style={{ color: '#888', fontSize: '0.875rem' }}>{tr('Nessuna attività collegata a questo incontro.')}</p>
        )}
      </div>
    </div>
  );
};

export default CompanyVisitDetail;
