import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink } from '../utils/openSignedLink';
import { config } from '../config';
import { Opportunity, OpportunityAdvance } from '../types';
import '../styles/Opportunities.css';
import { itNumberFormat } from '../utils/numberFormat';
import { tr } from '../i18n';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';

const formatCurrency = (val?: number, currency?: string) => {
  if (val == null) return '-';
  return itNumberFormat({ style: 'currency', currency: currency || 'EUR' }).format(val);
};

const STATUS_LABELS: Record<string, string> = {
  open: 'Aperta',
  in_progress: 'In corso',
  qualified: 'Qualificata',
  negotiation: 'In trattativa',
  closed_won: 'Chiusa vinta',
  closed_lost: 'Chiusa persa',
};

export const OpportunityDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Advance form
  const [advDate, setAdvDate] = useState(new Date().toISOString().split('T')[0]);
  const [advDescription, setAdvDescription] = useState('');
  const [advFiles, setAdvFiles] = useState<File[]>([]);
  const [addingAdvance, setAddingAdvance] = useState(false);
  const advFileRef = useRef<HTMLInputElement>(null);

  // Linked report data
  const [reportTasks, setReportTasks] = useState<any[]>([]);
  const [reportAttachments, setReportAttachments] = useState<any[]>([]);
  const [opportunityTasks, setOpportunityTasks] = useState<any[]>([]);

  // Attachment upload
  const mainFileRef = useRef<HTMLInputElement>(null);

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
    if (!id) return;
    loadOpportunity();
  }, [id]);

  const loadOpportunity = async () => {
    try {
      const res = await apiService.getOpportunityById(id!);
      if (res.success && res.data) {
        setOpportunity(res.data);
        // Load linked report tasks and attachments
        if (res.data.report_id && res.data.client_id) {
          try {
            const todosRes = await apiService.getTodos({ clientId: res.data.client_id });
            if (todosRes.success && todosRes.data) {
              const all = Array.isArray(todosRes.data) ? todosRes.data : [];
              setReportTasks(all.filter((t: any) => t.visit_report_id === res.data.report_id));
            }
          } catch {}
          if (res.data.report?.attachments) setReportAttachments(res.data.report.attachments);
        }
        // Load tasks linked to this opportunity
        try {
          const todosRes = await apiService.getTodos({ clientId: res.data.client_id });
          if (todosRes.success && todosRes.data) {
            const all = Array.isArray(todosRes.data) ? todosRes.data : [];
            setOpportunityTasks(all.filter((t: any) => t.opportunity_id === id));
          }
        } catch {}
      } else {
        setError(tr('Opportunità non trovata'));
      }
    } catch (err) {
      setError(tr('Errore nel caricamento dell\'opportunità'));
    } finally {
      setLoading(false);
    }
  };

  // ---- Attachments ----
  const handleUploadAttachment = async (file: File) => {
    try {
      await apiService.uploadOpportunityAttachment(id!, file);
      setSuccess(tr('Allegato caricato'));
      loadOpportunity();
    } catch {
      setError(tr('Errore durante il caricamento dell\'allegato'));
    }
  };

  const handleDownloadAttachment = async (attachmentId: string, filename: string) => {
    try {
      const res = await apiService.downloadOpportunityAttachment(id!, attachmentId);
      if (res.success && res.data?.url) {
        window.open(res.data.url, '_blank');
      }
    } catch {
      setError(tr('Errore durante il download dell\'allegato'));
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!window.confirm(tr('Eliminare questo allegato?'))) return;
    try {
      await apiService.deleteOpportunityAttachment(id!, attachmentId);
      setSuccess(tr('Allegato eliminato'));
      loadOpportunity();
    } catch {
      setError(tr('Errore durante l\'eliminazione dell\'allegato'));
    }
  };

  // ---- Advances ----
  const handleAddAdvance = async () => {
    if (!advDescription.trim()) return;
    setAddingAdvance(true);
    try {
      const res = await apiService.addOpportunityAdvance(id!, { date: advDate, description: advDescription.trim() });
      if (res.success && res.data) {
        const newAdvanceId = res.data.id;
        // Upload files for this advance
        for (const file of advFiles) {
          try {
            await apiService.uploadOpportunityAdvanceAttachment(id!, newAdvanceId, file);
          } catch {
            console.error('Failed to upload advance attachment');
          }
        }
        setAdvDate(new Date().toISOString().split('T')[0]);
        setAdvDescription('');
        setAdvFiles([]);
        setSuccess(tr('Avanzamento aggiunto'));
        loadOpportunity();
      }
    } catch {
      setError(tr('Errore durante l\'aggiunta dell\'avanzamento'));
    } finally {
      setAddingAdvance(false);
    }
  };

  const handleDeleteAdvance = async (advanceId: string) => {
    if (!window.confirm(tr('Eliminare questo avanzamento?'))) return;
    try {
      await apiService.deleteOpportunityAdvance(id!, advanceId);
      setSuccess(tr('Avanzamento eliminato'));
      loadOpportunity();
    } catch {
      setError(tr('Errore durante l\'eliminazione dell\'avanzamento'));
    }
  };

  // Advance attachment handlers
  const handleDownloadAdvanceAttachment = async (advanceId: string, attachmentId: string) => {
    try {
      const res = await apiService.downloadOpportunityAdvanceAttachment(id!, advanceId, attachmentId);
      if (res.success && res.data?.url) {
        window.open(res.data.url, '_blank');
      }
    } catch {
      setError(tr('Errore durante il download dell\'allegato'));
    }
  };

  const handleDeleteAdvanceAttachment = async (advanceId: string, attachmentId: string) => {
    if (!window.confirm(tr('Eliminare questo allegato?'))) return;
    try {
      await apiService.deleteOpportunityAdvanceAttachment(id!, advanceId, attachmentId);
      setSuccess(tr('Allegato eliminato'));
      loadOpportunity();
    } catch {
      setError(tr('Errore durante l\'eliminazione dell\'allegato'));
    }
  };

  const handleUploadAdvanceAttachment = async (advanceId: string, file: File) => {
    try {
      await apiService.uploadOpportunityAdvanceAttachment(id!, advanceId, file);
      setSuccess(tr('Allegato caricato'));
      loadOpportunity();
    } catch {
      setError(tr('Errore durante il caricamento dell\'allegato'));
    }
  };

  // ---- Create Task ----
  const handleCreateTask = () => {
    navigate(`/todos/new?clientId=${opportunity?.client_id || ''}&companyId=${opportunity?.company_id || ''}&opportunityId=${id}&returnTo=/opportunities/${id}`);
  };

  if (loading) return <div className="opp-detail-page"><div className="opp-loading">{tr('Caricamento...')}</div></div>;
  if (!opportunity) return <div className="opp-detail-page"><div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>{tr('Non trovato')}</div></div>;

  return (
    <div className="opp-detail-page">
      {/* Header */}
      <div className="opp-detail-header">
        <h1>{tr('Dettagli opportunità')}</h1>
        <button className="opp-detail-back" onClick={() => navigate('/opportunities')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
          {tr('Indietro')}
        </button>
      </div>

      {/* Alerts */}
      {error && <div className="opp-alert opp-alert-error">{error}</div>}
      {success && <div className="opp-alert opp-alert-success">{success}</div>}

      {/* Testata */}
      <div className="opp-detail-card">
        <div className="opp-detail-grid">
          <div className="opp-detail-field opp-detail-full">
            <label>{tr('Titolo')}</label>
            <p style={{ fontSize: '1.125rem', fontWeight: 600 }}>{opportunity.title}</p>
          </div>
          <div className="opp-detail-field">
            <label>{tr('Cliente')}</label>
            <p>{opportunity.client?.name || '-'}</p>
          </div>
          <div className="opp-detail-field">
            <label>{tr('Fornitore')}</label>
            <p>{opportunity.company?.name || '-'}</p>
          </div>
          <div className="opp-detail-field">
            <label>{tr('Stato')}</label>
            <p>{STATUS_LABELS[opportunity.status] ? tr(STATUS_LABELS[opportunity.status]) : opportunity.status}</p>
          </div>
          <div className="opp-detail-field">
            <label>{tr('Data di chiusura prevista')}</label>
            <p>{formatDate(opportunity.expected_close_date)}</p>
          </div>
          <div className="opp-detail-field">
            <label>{tr('Valore stimato')}</label>
            <p>{formatCurrency(opportunity.estimated_value, opportunity.currency)}</p>
          </div>
          <div className="opp-detail-field">
            <label>{tr('Valuta')}</label>
            <p>{opportunity.currency || 'EUR'}</p>
          </div>
          {opportunity.visit_id && (
            <div className="opp-detail-field">
              <label>{tr('Incontro')}</label>
              <p><Link to={`/visits/${opportunity.visit_id}`} style={{ color: 'var(--color-info)', textDecoration: 'none' }}>{tr('Vedi incontro')}</Link></p>
            </div>
          )}
          {opportunity.report_id && opportunity.report && (
            <div className="opp-detail-field">
              <label>{tr('Report fornitore')}</label>
              <p>{opportunity.report.company?.name || '-'} - {opportunity.report.section || '-'}</p>
            </div>
          )}
          <div className="opp-detail-field">
            <label>{tr('Creata')}</label>
            <p>{formatDate(opportunity.created_at)}{opportunity.created_by_user ? ' ' + tr('da {name}', { name: opportunity.created_by_user.name }) : ''}</p>
          </div>
        </div>

        {/* Linked Report Tasks */}
        {reportTasks.length > 0 && (
          <>
            <hr className="opp-detail-divider" />
            <h3 style={{ fontSize: '1rem', margin: '0 0 0.5rem' }}>{tr('Attività del report ({n})', { n: reportTasks.length })}</h3>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Attività')}</th>
                  <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Assegnata a')}</th>
                  <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Scadenza')}</th>
                  <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Stato')}</th>
                </tr>
              </thead>
              <tbody>
                {reportTasks.map((t: any) => (
                  <tr key={t.id} style={{ borderBottom: '1px solid #eee', cursor: 'pointer' }}
                    onClick={() => navigate(`/tasks?highlight=${t.id}`)}
                  >
                    <td style={{ padding: '0.4rem 0.75rem', color: 'var(--color-info)' }}>{t.title}</td>
                    <td style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}>{t.assigned_to_user?.name || '-'}</td>
                    <td style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}>{t.due_date ? formatDate(t.due_date) : '-'}</td>
                    <td style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}>{t.status === 'done' ? tr('Completata') : t.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* Linked Report Attachments */}
        {reportAttachments.length > 0 && (
          <>
            <hr className="opp-detail-divider" />
            <h3 style={{ fontSize: '1rem', margin: '0 0 0.5rem' }}>{tr('Allegati del report ({n})', { n: reportAttachments.length })}</h3>
            {reportAttachments.map((att: any) => (
              <div key={att.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.4rem 0', fontSize: '0.85rem', borderBottom: '1px solid #eee' }}>
                <span style={{ fontSize: '1rem' }}>📎</span>
                <span style={{ flex: 1, wordBreak: 'break-all' }}>{att.filename}</span>
                <span style={{ color: '#888', fontSize: '0.75rem' }}>({(att.file_size / 1024 / 1024).toFixed(1)} MB)</span>
                <button onClick={() => {
                  openSignedLink(() => apiService.getReportAttachmentLink(opportunity.visit_id, opportunity.report_id, att.id, 'preview'));
                }} style={{ padding: '0.25rem 0.5rem', border: '1px solid #ccc', borderRadius: '4px', background: 'white', cursor: 'pointer', fontSize: '0.8rem' }}>{tr('Vedi')}</button>
              </div>
            ))}
          </>
        )}

        {opportunity.description && (
          <>
            <hr className="opp-detail-divider" />
            <div className="opp-detail-field">
              <label>{tr('Descrizione')}</label>
              <p style={{ whiteSpace: 'pre-wrap' }}>{opportunity.description}</p>
            </div>
          </>
        )}

        <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--color-border)', display: 'flex', gap: '0.5rem' }}>
          <button
            onClick={() => navigate(`/opportunities/${opportunity.id}/edit`)}
            style={{ padding: '0.6rem 1.2rem', background: '#3C6B94', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.875rem', fontWeight: 600 }}
          >
            {tr('Modifica')}
          </button>
          <button className="opp-task-btn" onClick={handleCreateTask}>
            {tr('+ Crea attività')}
          </button>
        </div>
      </div>

      {/* Opportunity Tasks */}
      {opportunityTasks.length > 0 && (
        <div className="opp-detail-card">
          <h3 style={{ fontSize: '1rem', margin: '0 0 0.75rem' }}>{tr('Attività ({n})', { n: opportunityTasks.length })}</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Attività')}</th>
                <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Assegnata a')}</th>
                <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Scadenza')}</th>
                <th style={{ textAlign: 'left', padding: '0.4rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#888', borderBottom: '1px solid #e0e0e0' }}>{tr('Stato')}</th>
              </tr>
            </thead>
            <tbody>
              {opportunityTasks.map((t: any) => (
                <tr key={t.id} style={{ borderBottom: '1px solid #eee', cursor: 'pointer' }}
                  onClick={() => navigate(`/tasks?highlight=${t.id}`)}
                >
                  <td style={{ padding: '0.4rem 0.75rem', color: 'var(--color-info)' }}>{t.title}</td>
                  <td style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}>{t.assigned_to_user?.name || '-'}</td>
                  <td style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}>{t.due_date ? formatDate(t.due_date) : '-'}</td>
                  <td style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}>{t.status === 'done' ? tr('Completata') : t.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Attachments section */}
      <div className="opp-detail-card">
        <div className="opp-attachments-section">
          <h3>{tr('Allegati')}</h3>
          {opportunity.attachments && opportunity.attachments.length > 0 ? (
            <div className="opp-attachment-list">
              {opportunity.attachments.map(att => (
                <div key={att.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                  <span>📎</span>
                  <span style={{ flex: 1, wordBreak: 'break-word', lineHeight: '1.3' }}>{att.filename}</span>
                  <span style={{ color: '#888', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{att.file_size ? `(${(att.file_size / 1024 / 1024).toFixed(1)} MB)` : ''}</span>
                  <button
                    onClick={async () => { const res = await apiService.downloadOpportunityAttachment(opportunity!.id, att.id); if (res.success && res.data?.url) window.open(res.data.url, '_blank'); }}
                    style={{ padding: '2px 8px', border: '1px solid #ccc', borderRadius: '3px', background: '#fff', cursor: 'pointer', fontSize: '0.8rem' }}
                  >{tr('Vedi')}</button>
                  <button
                    onClick={async () => { const res = await apiService.downloadOpportunityAttachment(opportunity!.id, att.id); if (res.success && res.data?.url) { const a = document.createElement('a'); a.href = res.data.url; a.download = att.filename; a.target = '_blank'; a.click(); } }}
                    style={{ padding: '2px 8px', border: 'none', borderRadius: '3px', background: 'var(--color-info)', color: '#fff', cursor: 'pointer', fontSize: '0.8rem' }}
                  >{tr('Scarica')}</button>
                  <button onClick={() => handleDeleteAttachment(att.id)} style={{ padding: '2px 6px', border: 'none', background: 'transparent', color: '#c00', cursor: 'pointer', fontSize: '0.9rem' }} title={tr('Elimina')}>✕</button>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ fontSize: '0.813rem', color: 'var(--color-text-tertiary)', margin: '0 0 0.5rem' }}>{tr('Nessun allegato.')}</p>
          )}
          <input
            ref={mainFileRef}
            type="file"
            style={{ display: 'none' }}
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) handleUploadAttachment(file);
              e.target.value = '';
            }}
          />
          <div
            onDragOver={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--color-info)'; e.currentTarget.style.background = '#f0f7ff'; }}
            onDragLeave={e => { e.currentTarget.style.borderColor = '#ccc'; e.currentTarget.style.background = 'transparent'; }}
            onDrop={e => { e.preventDefault(); e.currentTarget.style.borderColor = '#ccc'; e.currentTarget.style.background = 'transparent'; const files = e.dataTransfer.files; if (files.length > 0) { Array.from(files).forEach(f => handleUploadAttachment(f)); } }}
            onClick={() => mainFileRef.current?.click()}
            style={{ border: '2px dashed #ccc', borderRadius: '8px', padding: '1rem', textAlign: 'center', cursor: 'pointer', fontSize: '0.85rem', color: '#888', marginTop: '0.5rem' }}
          >
            📎 {tr('Trascina qui i file o clicca per caricarli')}
          </div>
        </div>
      </div>

      {/* Advances section */}
      <div className="opp-detail-card">
        <div className="opp-advances-section">
          <h3>{tr('Avanzamenti')}</h3>
          {opportunity.advances && opportunity.advances.length > 0 ? (
            opportunity.advances.map((adv: OpportunityAdvance) => (
              <div key={adv.id} className="opp-advance-item">
                <div className="opp-advance-header">
                  <div>
                    <span className="opp-advance-date">{formatDate(adv.date)}</span>
                    {adv.created_by_user && <span className="opp-advance-by">{tr('da {name}', { name: adv.created_by_user.name })}</span>}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <button
                      onClick={() => navigate(`/todos/new?clientId=${opportunity?.client_id || ''}&companyId=${opportunity?.company_id || ''}&opportunityId=${id}&returnTo=/opportunities/${id}`)}
                      style={{ padding: '0.3rem 0.6rem', background: 'var(--color-info)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}
                    >
                      {tr('+ Attività')}
                    </button>
                    <button className="opp-advance-delete" onClick={() => handleDeleteAdvance(adv.id)}>{tr('Elimina')}</button>
                  </div>
                </div>
                <div className="opp-advance-description">{adv.description}</div>
                {/* Advance attachments */}
                {adv.attachments && adv.attachments.length > 0 && (
                  <div style={{ marginTop: '0.5rem' }}>
                    {adv.attachments.map(att => (
                      <div key={att.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.5rem', fontSize: '0.85rem', padding: '0.4rem 0.5rem', background: '#f9f9f6', borderRadius: '4px' }}>
                        <span style={{ marginTop: '2px' }}>📎</span>
                        <span style={{ flex: 1, wordBreak: 'break-word', lineHeight: '1.4' }}>{att.filename}
                          <span style={{ color: '#888', fontSize: '0.75rem', marginLeft: '0.3rem' }}>{att.file_size ? `(${(att.file_size / 1024 / 1024).toFixed(1)} MB)` : ''}</span>
                        </span>
                        <div style={{ display: 'flex', gap: '0.3rem', flexShrink: 0 }}>
                          <button
                            onClick={async () => { const res = await apiService.downloadOpportunityAdvanceAttachment(opportunity!.id, adv.id, att.id); if (res.success && res.data?.url) window.open(res.data.url, '_blank'); }}
                            style={{ padding: '3px 8px', border: '1px solid #ccc', borderRadius: '3px', background: '#fff', cursor: 'pointer', fontSize: '0.75rem', whiteSpace: 'nowrap' }}
                          >{tr('Vedi')}</button>
                          <button
                            onClick={async () => { const res = await apiService.downloadOpportunityAdvanceAttachment(opportunity!.id, adv.id, att.id); if (res.success && res.data?.url) { const a = document.createElement('a'); a.href = res.data.url; a.download = att.filename; a.target = '_blank'; a.click(); } }}
                            style={{ padding: '3px 8px', border: 'none', borderRadius: '3px', background: 'var(--color-info)', color: '#fff', cursor: 'pointer', fontSize: '0.75rem', whiteSpace: 'nowrap' }}
                          >{tr('Scarica')}</button>
                          <button onClick={() => handleDeleteAdvanceAttachment(adv.id, att.id)} style={{ padding: '3px 6px', border: 'none', background: 'transparent', color: '#c00', cursor: 'pointer', fontSize: '0.85rem' }}>✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {/* Drag & drop + click upload for advance */}
                <div
                  onDragOver={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--color-info)'; e.currentTarget.style.background = '#f0f7ff'; }}
                  onDragLeave={e => { e.currentTarget.style.borderColor = '#ccc'; e.currentTarget.style.background = 'transparent'; }}
                  onDrop={e => { e.preventDefault(); e.currentTarget.style.borderColor = '#ccc'; e.currentTarget.style.background = 'transparent'; Array.from(e.dataTransfer.files).forEach(f => handleUploadAdvanceAttachment(adv.id, f)); }}
                  onClick={() => { const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.onchange = (ev: any) => { Array.from(ev.target?.files || []).forEach((f: any) => handleUploadAdvanceAttachment(adv.id, f)); }; input.click(); }}
                  style={{ border: '1px dashed #ccc', borderRadius: '6px', padding: '0.5rem', textAlign: 'center', cursor: 'pointer', fontSize: '0.8rem', color: '#888', marginTop: '0.4rem' }}
                >
                  📎 {tr('Trascina i file o clicca per allegarli')}
                </div>
              </div>
            ))
          ) : (
            <p style={{ fontSize: '0.813rem', color: 'var(--color-text-tertiary)', margin: '0 0 0.5rem' }}>{tr('Nessun avanzamento.')}</p>
          )}

          {/* Inline add advance form */}
          <div className="opp-add-advance">
            <h4>{tr('Aggiungi avanzamento')}</h4>
            <div className="opp-add-advance-row">
              <input type="date" value={advDate} onChange={e => setAdvDate(e.target.value)} />
              <textarea
                placeholder={tr('Descrivi l\'avanzamento...')}
                value={advDescription}
                onChange={e => setAdvDescription(e.target.value)}
                rows={1}
              />
              <button
                className="opp-advance-add-btn"
                onClick={handleAddAdvance}
                disabled={addingAdvance || !advDescription.trim()}
              >
                {addingAdvance ? tr('Aggiunta...') : tr('Aggiungi')}
              </button>
            </div>
            <div className="opp-add-advance-files">
              <input
                ref={advFileRef}
                type="file"
                style={{ display: 'none' }}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) setAdvFiles(prev => [...prev, file]);
                  e.target.value = '';
                }}
              />
              <label className="opp-upload-label" onClick={() => advFileRef.current?.click()}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                {tr('Allega file')}
              </label>
              {advFiles.map((f, i) => (
                <span key={i} className="opp-add-advance-file-chip">
                  {f.name}
                  <button onClick={() => setAdvFiles(prev => prev.filter((_, idx) => idx !== i))}>x</button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OpportunityDetail;
