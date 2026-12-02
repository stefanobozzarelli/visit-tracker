import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink } from '../utils/openSignedLink';
import { config } from '../config';
import { Opportunity, OpportunityAdvance } from '../types';
import '../styles/ProjectDetail.css';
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

const STATUS_CLASS: Record<string, string> = { in_progress: 'pause', qualified: 'done', negotiation: 'pause', closed_won: 'ok', closed_lost: 'stop' };

const P = '#6F303A';      // Tibetan Red
const SPICE = '#AF6047';  // Spice Route
const SUDAN = '#A46F37';  // Sudan Brown
const TIGER = '#937D64';  // Tiger's Eye
const PALM = '#B0AF6A';   // Palm
const AQUA = '#94CCCF';   // Aqua Splash

const Field: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="pd-field">
    <span className="pd-field-label">{label}</span>
    <span className={`pd-field-value${!value || value === '-' ? ' empty' : ''}`}>{value && value !== '-' ? value : '—'}</span>
  </div>
);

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

  if (loading) return <div className="pd-page opd-page"><p className="pd-empty">{tr('Caricamento...')}</p></div>;
  if (!opportunity) return <div className="pd-page opd-page"><p className="pd-empty" style={{ color: 'var(--pantone-tibetan-red)' }}>{tr('Non trovato')}</p></div>;

  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);
  const statusLabel = STATUS_LABELS[opportunity.status] ? tr(STATUS_LABELS[opportunity.status]) : opportunity.status;
  const attachments = opportunity.attachments || [];
  const advances = opportunity.advances || [];
  const dropOn = (el: HTMLElement) => { el.classList.add('is-over'); };
  const dropOff = (el: HTMLElement) => { el.classList.remove('is-over'); };

  const taskRows = (tasks: any[]) => (
    <div className="pd-list">
      {tasks.map((t: any) => (
        <button key={t.id} type="button" className="pd-row" onClick={() => navigate(`/tasks?highlight=${t.id}`)}>
          <div style={{ minWidth: 0 }}>
            <strong>{t.title}</strong>
            <small>{tr('Assegnata a')}: {t.assigned_to_user?.name || '-'} · {tr('Scadenza')}: {t.due_date ? formatDate(t.due_date) : '-'}</small>
          </div>
          <span className="pd-row-amount">
            <span className={`pd-status ${t.status === 'done' ? 'ok' : ''}`}><i />{t.status === 'done' ? tr('Completata') : t.status}</span>
            <span className="pd-row-go">→</span>
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="pd-page opd-page">
      <button className="pd-back" onClick={() => navigate('/opportunities')}>← {tr('Indietro')}</button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Opportunità')}</span>
            {opportunity.status && <span className={`pd-status ${STATUS_CLASS[opportunity.status] || ''}`}><i />{statusLabel}</span>}
            <span className="pd-chip pd-chip-soft">{opportunity.currency || 'EUR'}</span>
          </div>
          <h1 className="pd-title">{opportunity.title || tr('Dettagli opportunità')}</h1>
          <p className="pd-subtitle">
            {[opportunity.client?.name, opportunity.company?.name].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <div className="opd-hero-actions">
          <button className="pd-btn pd-btn-primary" onClick={() => navigate(`/opportunities/${opportunity.id}/edit`)}>{tr('Modifica')}</button>
          <button className="pd-btn" onClick={handleCreateTask}>{tr('+ Crea attività')}</button>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="opp-alert opp-alert-error">{error}</div>}
      {success && <div className="opp-alert opp-alert-success">{success}</div>}

      {/* Key figures */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent(P)}>
          <span>{tr('Valore stimato')}</span>
          <strong>{formatCurrency(opportunity.estimated_value, opportunity.currency)}</strong>
        </div>
        <div className="pd-kpi" style={accent(SUDAN)}>
          <span>{tr('Data di chiusura prevista')}</span>
          <strong>{formatDate(opportunity.expected_close_date)}</strong>
        </div>
        <div className="pd-kpi" style={accent(PALM)}>
          <span>{tr('Avanzamenti')}</span>
          <strong>{advances.length}</strong>
        </div>
        <div className="pd-kpi" style={accent(AQUA)}>
          <span>{tr('Allegati')}</span>
          <strong>{attachments.length}</strong>
        </div>
      </div>

      {/* Info cards */}
      <div className="pd-grid">
        <section className="pd-card" style={accent(SPICE)}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>●</span>{tr('Parti coinvolte')}</h3>
          <div className="pd-fields">
            <Field label={tr('Cliente')} value={opportunity.client?.name || ''} />
            <Field label={tr('Fornitore')} value={opportunity.company?.name || ''} />
            {opportunity.visit_id && (
              <div className="pd-field">
                <span className="pd-field-label">{tr('Incontro')}</span>
                <span className="pd-field-value"><Link to={`/visits/${opportunity.visit_id}`} className="opd-link">{tr('Vedi incontro')}</Link></span>
              </div>
            )}
            {opportunity.report_id && opportunity.report && (
              <Field label={tr('Report fornitore')} value={`${opportunity.report.company?.name || '-'} - ${opportunity.report.section || '-'}`} />
            )}
          </div>
        </section>

        <section className="pd-card" style={accent(TIGER)}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Dati opportunità')}</h3>
          <div className="pd-fields">
            <Field label={tr('Stato')} value={statusLabel || ''} />
            <Field label={tr('Valuta')} value={opportunity.currency || 'EUR'} />
            <Field label={tr('Data di chiusura prevista')} value={formatDate(opportunity.expected_close_date)} />
            <Field label={tr('Creata')} value={`${formatDate(opportunity.created_at)}${opportunity.created_by_user ? ' ' + tr('da {name}', { name: opportunity.created_by_user.name }) : ''}`} />
          </div>
        </section>

        {opportunity.description && (
          <section className="pd-card pd-card-wide" style={accent(SUDAN)}>
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Descrizione')}</h3>
            <p className="pd-note">{opportunity.description}</p>
          </section>
        )}
      </div>

      {/* Opportunity Tasks */}
      {opportunityTasks.length > 0 && (
        <section className="pd-panel" style={accent(SPICE)}>
          <div className="pd-panel-head"><h2>{tr('Attività ({n})', { n: opportunityTasks.length })}</h2></div>
          {taskRows(opportunityTasks)}
        </section>
      )}

      {/* Linked Report Tasks */}
      {reportTasks.length > 0 && (
        <section className="pd-panel" style={accent(TIGER)}>
          <div className="pd-panel-head"><h2>{tr('Attività del report ({n})', { n: reportTasks.length })}</h2></div>
          {taskRows(reportTasks)}
        </section>
      )}

      {/* Linked Report Attachments */}
      {reportAttachments.length > 0 && (
        <section className="pd-panel" style={accent(AQUA)}>
          <div className="pd-panel-head"><h2>{tr('Allegati del report ({n})', { n: reportAttachments.length })}</h2></div>
          <div className="pd-list">
            {reportAttachments.map((att: any) => (
              <div key={att.id} className="pd-row pd-row-static">
                <div style={{ minWidth: 0 }}>
                  <strong className="opd-break">📎 {att.filename}</strong>
                  <small>{(att.file_size / 1024 / 1024).toFixed(1)} MB</small>
                </div>
                <div className="opd-row-actions">
                  <button type="button" className="pd-btn pd-btn-sm" onClick={() => {
                    openSignedLink(() => apiService.getReportAttachmentLink(opportunity.visit_id, opportunity.report_id, att.id, 'preview'));
                  }}>{tr('Vedi')}</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Attachments section */}
      <section className="pd-panel" style={accent(TIGER)}>
        <div className="pd-panel-head">
          <h2>{tr('Allegati')}<span className="pd-panel-extra">{attachments.length}</span></h2>
        </div>
        {attachments.length > 0 ? (
          <div className="pd-list">
            {attachments.map(att => (
              <div key={att.id} className="pd-row pd-row-static">
                <div style={{ minWidth: 0 }}>
                  <strong className="opd-break">📎 {att.filename}</strong>
                  {att.file_size ? <small>{(att.file_size / 1024 / 1024).toFixed(1)} MB</small> : null}
                </div>
                <div className="opd-row-actions">
                  <button
                    type="button" className="pd-btn pd-btn-sm"
                    onClick={async () => { const res = await apiService.downloadOpportunityAttachment(opportunity!.id, att.id); if (res.success && res.data?.url) window.open(res.data.url, '_blank'); }}
                  >{tr('Vedi')}</button>
                  <button
                    type="button" className="pd-btn pd-btn-primary pd-btn-sm"
                    onClick={async () => { const res = await apiService.downloadOpportunityAttachment(opportunity!.id, att.id); if (res.success && res.data?.url) { const a = document.createElement('a'); a.href = res.data.url; a.download = att.filename; a.target = '_blank'; a.click(); } }}
                  >{tr('Scarica')}</button>
                  <button type="button" className="opd-x" onClick={() => handleDeleteAttachment(att.id)} title={tr('Elimina')}>✕</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="pd-empty">{tr('Nessun allegato.')}</p>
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
          className="opd-drop"
          onDragOver={e => { e.preventDefault(); dropOn(e.currentTarget); }}
          onDragLeave={e => { dropOff(e.currentTarget); }}
          onDrop={e => { e.preventDefault(); dropOff(e.currentTarget); const files = e.dataTransfer.files; if (files.length > 0) { Array.from(files).forEach(f => handleUploadAttachment(f)); } }}
          onClick={() => mainFileRef.current?.click()}
        >
          📎 {tr('Trascina qui i file o clicca per caricarli')}
        </div>
      </section>

      {/* Advances section */}
      <section className="pd-panel" style={accent(PALM)}>
        <div className="pd-panel-head">
          <h2>{tr('Avanzamenti')}<span className="pd-panel-extra">{advances.length}</span></h2>
        </div>
        {advances.length > 0 ? (
          advances.map((adv: OpportunityAdvance) => (
            <div key={adv.id} className="opp-advance-item opd-advance">
              <div className="opp-advance-header">
                <div>
                  <span className="opp-advance-date">{formatDate(adv.date)}</span>
                  {adv.created_by_user && <span className="opp-advance-by">{tr('da {name}', { name: adv.created_by_user.name })}</span>}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="pd-btn pd-btn-primary pd-btn-sm"
                    onClick={() => navigate(`/todos/new?clientId=${opportunity?.client_id || ''}&companyId=${opportunity?.company_id || ''}&opportunityId=${id}&returnTo=/opportunities/${id}`)}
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
                    <div key={att.id} className="opd-adv-att">
                      <span style={{ marginTop: '2px' }}>📎</span>
                      <span style={{ flex: 1, wordBreak: 'break-word', lineHeight: '1.4' }}>{att.filename}
                        <span style={{ color: 'var(--color-text-tertiary)', fontSize: '0.75rem', marginLeft: '0.3rem' }}>{att.file_size ? `(${(att.file_size / 1024 / 1024).toFixed(1)} MB)` : ''}</span>
                      </span>
                      <div className="opd-row-actions">
                        <button
                          type="button" className="pd-btn pd-btn-sm"
                          onClick={async () => { const res = await apiService.downloadOpportunityAdvanceAttachment(opportunity!.id, adv.id, att.id); if (res.success && res.data?.url) window.open(res.data.url, '_blank'); }}
                        >{tr('Vedi')}</button>
                        <button
                          type="button" className="pd-btn pd-btn-primary pd-btn-sm"
                          onClick={async () => { const res = await apiService.downloadOpportunityAdvanceAttachment(opportunity!.id, adv.id, att.id); if (res.success && res.data?.url) { const a = document.createElement('a'); a.href = res.data.url; a.download = att.filename; a.target = '_blank'; a.click(); } }}
                        >{tr('Scarica')}</button>
                        <button type="button" className="opd-x" onClick={() => handleDeleteAdvanceAttachment(adv.id, att.id)}>✕</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {/* Drag & drop + click upload for advance */}
              <div
                className="opd-drop opd-drop-sm"
                onDragOver={e => { e.preventDefault(); dropOn(e.currentTarget); }}
                onDragLeave={e => { dropOff(e.currentTarget); }}
                onDrop={e => { e.preventDefault(); dropOff(e.currentTarget); Array.from(e.dataTransfer.files).forEach(f => handleUploadAdvanceAttachment(adv.id, f)); }}
                onClick={() => { const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.onchange = (ev: any) => { Array.from(ev.target?.files || []).forEach((f: any) => handleUploadAdvanceAttachment(adv.id, f)); }; input.click(); }}
              >
                📎 {tr('Trascina i file o clicca per allegarli')}
              </div>
            </div>
          ))
        ) : (
          <p className="pd-empty">{tr('Nessun avanzamento.')}</p>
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
      </section>
    </div>
  );
};

export default OpportunityDetail;
