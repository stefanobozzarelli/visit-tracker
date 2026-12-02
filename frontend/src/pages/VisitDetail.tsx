import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink, downloadSignedLink } from '../utils/openSignedLink';
import { config } from '../config';
import { Visit, VisitReport, CustomerOrder, TodoItem } from '../types';
import { decodeMetadata, filterDisplayReports } from '../utils/visitMetadata';
import { compressImages } from '../utils/compressImage';
import { openEmailWithPdf } from '../utils/openEmailWithPdf';
import '../styles/CrudPages.css';
import '../styles/VisitForms.css';
import { fmtNum } from '../utils/numberFormat';
import { ChangeHistory } from '../components/ChangeHistory';
import { tr } from '../i18n';

type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'completed';
const STATUS_CONFIG: Record<TaskStatus, { label: string; dot: string }> = {
  todo:        { label: 'Da fare',       dot: '#A46F37' },
  in_progress: { label: 'In corso', dot: '#3C6B94' },
  waiting:     { label: 'In attesa',     dot: '#6e6e73' },
  completed:   { label: 'Completata',   dot: '#5F6330' },
};

const normalizeStatus = (s: string): TaskStatus => {
  if (s === 'done') return 'completed';
  if (s in STATUS_CONFIG) return s as TaskStatus;
  return 'todo';
};

// Read-only task status pill
const TaskStatusPill: React.FC<{ task: TodoItem }> = ({ task }) => {
  const status = normalizeStatus(task.status);
  const conf = STATUS_CONFIG[status];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', padding: '0.3rem 0.75rem', borderRadius: '9999px', background: `rgba(${status === 'completed' ? '74, 118, 83' : status === 'in_progress' ? '74, 96, 120' : status === 'waiting' ? '110, 110, 115' : '176, 152, 64'}, 0.1)`, color: conf.dot, fontSize: '0.813rem', fontWeight: 600 }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: conf.dot }} />
      {tr(STATUS_CONFIG[status].label)}
    </span>
  );
};

// Read-only task table
const TaskTable: React.FC<{ tasks: TodoItem[]; onNavigate: (taskId: string) => void }> = ({ tasks, onNavigate }) => {
  if (tasks.length === 0) return null;
  const thStyle: React.CSSProperties = { textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--color-text-secondary)', borderBottom: '1px solid var(--color-border)' };
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
      <thead>
        <tr>
          <th style={thStyle}>{tr('Attività')}</th>
          <th style={thStyle}>{tr('Assegnata a')}</th>
          <th style={thStyle}>{tr('Scadenza')}</th>
          <th style={thStyle}>{tr('Stato')}</th>
        </tr>
      </thead>
      <tbody>
        {tasks.map(t => (
          <tr
            key={t.id}
            style={{ borderBottom: '1px solid var(--color-border)', cursor: 'pointer' }}
            onDoubleClick={() => onNavigate(t.id)}
          >
            <td style={{ padding: '0.5rem 0.75rem', color: 'var(--color-info)' }}>
              {t.title}
            </td>
            <td style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem' }}>{t.assigned_to_user?.name || '-'}</td>
            <td style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem' }}>{t.due_date ? new Date(t.due_date).toLocaleDateString('it-IT') : '-'}</td>
            <td style={{ padding: '0.5rem 0.75rem' }}>
              <TaskStatusPill task={t} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

type VisitStatus = 'scheduled' | 'completed' | 'cancelled';
const VISIT_STATUS_CONFIG: Record<VisitStatus, { label: string; color: string }> = {
  scheduled:  { label: 'Programmato',  color: '#87592A' },
  completed:  { label: 'Completato',  color: '#5F6330' },
  cancelled:  { label: 'Annullato',  color: '#6e6e73' },
};

export const VisitDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [visit, setVisit] = useState<Visit | null>(null);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [offers, setOffers] = useState<any[]>([]);
  const [allTasks, setAllTasks] = useState<TodoItem[]>([]);
  const [reportOpportunities, setReportOpportunities] = useState<Record<string, any[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [pasteTargetReportId, setPasteTargetReportId] = useState<string | null>(null);
  const [uploadingReportId, setUploadingReportId] = useState<string | null>(null);
  const [emailLoading, setEmailLoading] = useState<string | null>(null); // 'all' | reportId | null
  const [deliveryLoading, setDeliveryLoading] = useState<string | null>(null); // reportId being toggled

  /** Toggle dello stato di consegna di un singolo report al cliente */
  const handleToggleDelivery = async (reportId: string, currentlyDelivered: boolean) => {
    if (!visit) return;
    setDeliveryLoading(reportId);
    try {
      await apiService.setReportDelivery(visit.id, reportId, !currentlyDelivered);
      // Ricarica la visita per ottenere il nuovo delivered_at
      const updated = await apiService.getVisit(visit.id);
      if (updated.success && updated.data) setVisit(updated.data);
    } catch (e: any) {
      setError(tr('Errore aggiornamento stato consegna: {msg}', { msg: e?.message || tr('Errore sconosciuto') }));
    } finally {
      setDeliveryLoading(null);
    }
  };

  /** Download the email PDF as a plain .pdf file */
  const handleDownloadPdf = async (reportId?: string) => {
    if (!visit) return;
    const key = `pdf-${reportId || 'all'}`;
    setEmailLoading(key);
    try {
      const blob = await apiService.exportVisitEmailPdf(visit.id, reportId);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const clientSlug = (visit.client?.name || 'visita').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      a.download = `report-${clientSlug}${reportId ? '-sezione' : ''}-${Date.now()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(tr('Errore generazione PDF: {msg}', { msg: e?.message || tr('Errore sconosciuto') }));
    } finally {
      setEmailLoading(null);
    }
  };

  /** Share PDF via system share sheet → Mail. Subject copied to clipboard for ⌘V paste. */
  const handleGenerateEmail = async (reportId?: string, _reportSection?: string) => {
    if (!visit) return;
    const key = `eml-${reportId || 'all'}`;

    // 1. Calcola subject + copia clipboard SUBITO, prima del fetch PDF.
    //    Se aspettiamo dopo l'await, Safari perde il gesto utente e rifiuta writeText.
    const clientName = visit.client?.name || 'Cliente';
    const visitDateISO = new Date(visit.visit_date).toISOString().slice(0, 10);
    const subject = `${visitDateISO} Report "${clientName}"`;
    try { await navigator.clipboard.writeText(subject); }
    catch (e) { console.warn('[handleGenerateEmail] clipboard.writeText failed:', e); }

    setEmailLoading(key);
    try {
      const blob = await apiService.exportVisitEmailPdf(visit.id, reportId);
      const pdfFilename = `${subject.replace(/[/\\:*?<>|]/g, '')}.pdf`;
      await openEmailWithPdf(blob, pdfFilename, subject);
    } catch (e: any) {
      setError(tr('Errore condivisione: {msg}', { msg: e?.message || tr('Errore sconosciuto') }));
    } finally {
      setEmailLoading(null);
    }
  };

  /** Crea una bozza in Outlook con il PDF del report allegato, poi apre la bozza. */
  const handleOutlookDraft = async (reportId?: string) => {
    if (!visit) return;
    const key = `outlook-${reportId || 'all'}`;
    setError('');
    setSuccessMsg('');
    setEmailLoading(key);
    try {
      const res = await apiService.createOutlookDraft(visit.id, reportId ? { reportId } : {});
      if (res.success) {
        setSuccessMsg(tr('✓ Bozza creata in Outlook con il PDF allegato. La trovi nella cartella "Bozze" (anche nell’app desktop).'));
      } else {
        setError(res.error || tr('Errore creazione bozza Outlook'));
      }
    } catch (e: any) {
      const errCode = e?.response?.data?.error;
      if (errCode === 'OUTLOOK_NOT_CONNECTED' || e?.response?.status === 409) {
        if (window.confirm(tr('Outlook non è collegato. Vuoi collegarlo ora nelle impostazioni?'))) {
          navigate('/settings');
        }
      } else {
        setError(tr('Errore bozza Outlook: {msg}', { msg: errCode || e?.message || tr('Errore sconosciuto') }));
      }
    } finally {
      setEmailLoading(null);
    }
  };

  // Upload files to a specific report (images are compressed client-side first)
  const uploadFilesToReport = async (reportId: string, files: File[]) => {
    if (!visit || files.length === 0) return;
    setUploadingReportId(reportId);
    const token = localStorage.getItem('token');
    const compressed = await compressImages(files);
    for (const file of compressed) {
      try {
        const fd = new FormData();
        fd.append('file', file);
        await fetch(`${config.API_BASE_URL}/visits/${visit.id}/reports/${reportId}/upload`, {
          method: 'POST', body: fd,
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch (err) { console.error('Upload failed:', err); }
    }
    setUploadingReportId(null);
    const updated = await apiService.getVisit(visit.id);
    if (updated.success && updated.data) setVisit(updated.data);
  };

  // Global paste handler
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!pasteTargetReportId || !e.clipboardData) return;
      const files: File[] = [];
      for (let i = 0; i < e.clipboardData.items.length; i++) {
        const item = e.clipboardData.items[i];
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) {
            // Give pasted images a meaningful name
            const ext = file.type.split('/')[1] || 'png';
            const namedFile = new File([file], `pasted-${Date.now()}.${ext}`, { type: file.type });
            files.push(namedFile);
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        uploadFilesToReport(pasteTargetReportId, files);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [pasteTargetReportId, visit]);

  useEffect(() => { loadVisit(); }, [id, location.key]);

  useEffect(() => {
    if (successMsg) { const t = setTimeout(() => setSuccessMsg(''), 6000); return () => clearTimeout(t); }
  }, [successMsg]);

  const loadVisit = async () => {
    if (!id) return;
    try {
      setIsLoading(true);
      const response = await apiService.getVisit(id);
      if (response.success && response.data) {
        setVisit(response.data);

        try {
          const ordersResponse = await apiService.getOrdersByVisit(id);
          if (ordersResponse.success && ordersResponse.data) {
            setOrders(Array.isArray(ordersResponse.data) ? ordersResponse.data : []);
          }
        } catch {}

        try {
          const offersResponse = await apiService.getOffers({ visit_id: id });
          if (offersResponse.success && offersResponse.data) {
            setOffers(Array.isArray(offersResponse.data) ? offersResponse.data : []);
          }
        } catch {}

        // Load opportunities for this visit
        try {
          const oppRes = await apiService.getOpportunities({ visit_id: id });
          if (oppRes.success && oppRes.data) {
            const opps = Array.isArray(oppRes.data) ? oppRes.data : [];
            const byReport: Record<string, any[]> = {};
            opps.forEach((o: any) => { if (o.report_id) { if (!byReport[o.report_id]) byReport[o.report_id] = []; byReport[o.report_id].push(o); } });
            setReportOpportunities(byReport);
          }
        } catch {}

        // Load ALL tasks for this client
        try {
          const visitData = response.data;
          const todosRes = await apiService.getTodos({ clientId: visitData.client_id });
          if (todosRes.success && todosRes.data) {
            const all = Array.isArray(todosRes.data) ? todosRes.data : [];
            const reportIds = (visitData.reports || []).map((r: any) => r.id);
            // Tasks linked to reports of this visit
            const reportTasks = all.filter((t: any) => t.visit_report_id && reportIds.includes(t.visit_report_id));
            // General tasks: only those explicitly linked to THIS visit
            const generalTasks = all.filter((t: any) =>
              !t.visit_report_id && t.visit_id === id
            );
            setAllTasks([...reportTasks, ...generalTasks]);
          }
        } catch {}
      }
    } catch {
      setError(tr('Errore nel caricamento dell\'incontro'));
    } finally {
      setIsLoading(false);
    }
  };

  const visitMetadata = useMemo(() => visit ? decodeMetadata(visit.reports || []) : null, [visit]);
  const displayReports = useMemo(() => visit ? filterDisplayReports(visit.reports || []) : [], [visit]);

  const getTasksForReport = (reportId: string) => allTasks.filter(t => t.visit_report_id === reportId);
  const visitLevelTasks = allTasks.filter(t => !t.visit_report_id);
  const getOrdersForReport = (companyId: string) => orders.filter(o => o.supplier_id === companyId);
  const unmatchedOrders = orders.filter(o => !displayReports.some(r => r.company_id === o.supplier_id));

  const handleTaskNavigate = (taskId: string) => {
    navigate(`/tasks?highlight=${taskId}`);
  };

  if (isLoading) return <div style={{ padding: '2rem', textAlign: 'center' }}>{tr('Caricamento...')}</div>;
  if (!visit) return <div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>{tr('Incontro non trovato')}</div>;

  const statusConf = VISIT_STATUS_CONFIG[visit.status as VisitStatus] || VISIT_STATUS_CONFIG.scheduled;

  return (
    <div className="vx-page vx-detail">
      <button className="vx-back" onClick={() => navigate('/visits')}>{tr('← Torna agli incontri con i clienti')}</button>
      <div className="vx-head">
        <div>
          <h1>{visit.client?.name || tr('Incontro con il cliente')}</h1>
          <div className="vx-sub">{tr('Incontro con il cliente')} · {new Date(visit.visit_date).toLocaleDateString('it-IT')}</div>
        </div>
        <div className="vx-head-actions">
          <button
            onClick={() => handleDownloadPdf()}
            disabled={emailLoading !== null}
            className="vx-btn"
            title={tr('Scarica PDF con il report dell\'intera visita')}
          >
            {emailLoading === 'pdf-all' ? '⏳…' : '📄 PDF'}
          </button>
          <button
            onClick={() => handleGenerateEmail()}
            disabled={emailLoading !== null}
            className="vx-btn"
            title={tr('Condividi PDF (apre il share sheet di sistema)')}
          >
            {emailLoading === 'eml-all' ? '⏳…' : '✉️ ' + tr('Condividi')}
          </button>
          <button
            onClick={() => handleOutlookDraft()}
            disabled={emailLoading !== null}
            className="vx-btn"
            title={tr('Crea una bozza in Outlook con il PDF allegato')}
          >
            {emailLoading === 'outlook-all' ? '⏳…' : '📧 ' + tr('Bozza Outlook')}
          </button>
          <button
            onClick={() => navigate(`/todos/new?visitId=${id}&clientId=${visit.client_id}&returnTo=/visits/${id}`)}
            className="vx-btn"
          >
            {tr('+ Attività')}
          </button>
          <button className="vx-btn vx-primary" onClick={() => navigate(`/visits/${id}/edit`)}>{tr('Modifica')}</button>
        </div>
      </div>

      {error && <div style={{ padding: '0.75rem', marginBottom: '1rem', background: '#fee', border: '1px solid #fcc', borderRadius: '4px', color: '#c00' }}>{error}</div>}
      {successMsg && <div style={{ padding: '0.75rem', marginBottom: '1rem', background: '#e8f5e9', border: '1px solid #a5d6a7', borderRadius: '4px', color: '#2E7D32' }}>{successMsg}</div>}

      <div className="vx-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <div className="vx-avatar">{(visit.client?.name || '?').charAt(0)}</div>
            <div>
              <div className="vx-value" style={{ fontWeight: 600 }}>{visit.client?.name || '-'}</div>
              {visit.client?.country && <div style={{ fontSize: '15px', color: 'var(--color-text-secondary)' }}>{visit.client.country}</div>}
            </div>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', padding: '0.3rem 0.75rem', borderRadius: '9999px', background: `rgba(${statusConf.color === '#87592A' ? '148, 126, 53' : statusConf.color === '#5F6330' ? '74, 118, 83' : '110, 110, 115'}, 0.1)`, color: statusConf.color, fontSize: '0.813rem', fontWeight: 600 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: statusConf.color }} />
            {tr(statusConf.label)}
          </span>
        </div>
        <div className="vx-facts" style={{ marginBottom: '0.25rem' }}>
          <div>
            <label className="vx-label">{tr('Data')}</label>
            <p className="vx-value">{new Date(visit.visit_date).toLocaleDateString('it-IT')}</p>
          </div>
          <div>
            <label className="vx-label">{tr('Visitato da')}</label>
            <p className="vx-value">{visit.visited_by_user?.name || '-'}</p>
          </div>
          <div>
            <label className="vx-label">{tr('Tipo di incontro')}</label>
            <p className="vx-value">
              {visit.meeting_type === 'call' ? '\uD83D\uDCDE ' + tr('Chiamata') : visit.meeting_type === 'video_call' ? '\uD83D\uDCF9 ' + tr('Videochiamata') : '\uD83C\uDFE2 ' + tr('Di persona')}
            </p>
          </div>
          {(visit as any).trip && (
            <div>
              <label className="vx-label">{tr('Viaggio')}</label>
              <p className="vx-value"><a style={{ color: 'var(--color-info)', textDecoration: 'none' }} href={`/trips/${(visit as any).trip.id}`} onClick={e => { e.preventDefault(); navigate(`/trips/${(visit as any).trip.id}`); }}>{(visit as any).trip.name || tr('Viaggio')}{(visit as any).trip.destination ? ` · ${(visit as any).trip.destination}` : ''}</a></p>
            </div>
          )}
          {(visit as any).project && (
            <div>
              <label className="vx-label">{tr('Progetto')}</label>
              <p className="vx-value"><a style={{ color: 'var(--color-info)', textDecoration: 'none' }} href={`/projects/${(visit as any).project.id}`} onClick={e => { e.preventDefault(); navigate(`/projects/${(visit as any).project.id}`); }}>{(visit as any).project.project_code ? `${(visit as any).project.project_code} · ` : ''}{(visit as any).project.project_name || tr('Progetto #{n}', { n: (visit as any).project.project_number })}</a></p>
            </div>
          )}
          {visit.participants && (
            <div>
              <label className="vx-label">{tr('Partecipanti all\'incontro')}</label>
              <p className="vx-value" style={{ whiteSpace: 'pre-wrap' }}>{visit.participants}</p>
            </div>
          )}
        </div>
        {visitMetadata && (
          <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--color-border)' }}>
            <div className="vx-facts">
              {visitMetadata.location && <div><label className="vx-label">{tr('Luogo')}</label><p className="vx-value">{visitMetadata.location}</p></div>}
              {visitMetadata.purpose && <div><label className="vx-label">{tr('Scopo')}</label><p className="vx-value">{visitMetadata.purpose}</p></div>}
              {visitMetadata.outcome && <div><label className="vx-label">{tr('Esito')}</label><p className="vx-value">{visitMetadata.outcome}</p></div>}
              {visitMetadata.nextAction && <div><label className="vx-label">{tr('Prossima azione')}</label><p className="vx-value">{visitMetadata.nextAction}</p></div>}
            </div>
            {visitMetadata.followUpRequired && <div style={{ marginTop: '1rem' }}><label className="vx-label">{tr('Follow-up')}</label><p style={{ margin: 0, fontSize: '1rem', color: 'var(--color-warning)', fontWeight: 500 }}>{tr('Necessario')}</p></div>}
          </div>
        )}
      </div>

      {visit.preparation && (
        <div className="vx-card">
          <div className="vx-label">{tr('Preparazione / Note pre-incontro')}</div>
          <p className="vx-prose" style={{ color: 'var(--color-text-secondary)' }}>{visit.preparation}</p>
        </div>
      )}

      {displayReports.length > 0 && (
        <div>
          <div className="vx-section"><h2>{tr('Report per fornitore')}</h2><span>{displayReports.length === 1 ? tr('1 fornitore') : tr('{n} fornitori', { n: displayReports.length })}</span></div>
          <div>
            {displayReports.map((report) => {
              const reportTasks = getTasksForReport(report.id);
              return (
                <div key={report.id} className="vx-card vx-report">
                  <div style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '0.9rem' }}>
                      <div className="vx-avatar">{(report.company?.name || '?').charAt(0)}</div>
                      <div style={{ minWidth: 0 }}>
                        <div className="vx-report-company">{report.company?.name}</div>
                        <h3 className="vx-report-title" style={{ margin: 0 }}>{report.section}</h3>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ padding: '0.25rem 0.75rem', borderRadius: '4px', fontSize: '0.875rem', backgroundColor: report.status === 'draft' ? '#fff3cd' : report.status === 'submitted' ? '#d1ecf1' : '#d4edda', color: report.status === 'draft' ? '#856404' : report.status === 'submitted' ? '#0c5460' : '#155724' }}>{report.status}</span>
                          {report.delivered_at ? (
                            <button
                              onClick={() => handleToggleDelivery(report.id, true)}
                              disabled={deliveryLoading === report.id}
                              title={tr('Click per annullare la consegna')}
                              style={{
                                padding: '0.25rem 0.75rem',
                                borderRadius: '4px',
                                fontSize: '0.875rem',
                                backgroundColor: 'rgba(60, 107, 148, 0.12)',
                                color: '#2F5878',
                                border: '1px solid rgba(60, 107, 148, 0.3)',
                                cursor: deliveryLoading === report.id ? 'wait' : 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {deliveryLoading === report.id
                                ? '⏳…'
                                : tr('✓ Consegnato il {date}', { date: new Date(report.delivered_at).toLocaleDateString('it-IT') })}
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleDelivery(report.id, false)}
                              disabled={deliveryLoading === report.id}
                              title={tr('Marca questo report come consegnato al cliente')}
                              style={{
                                padding: '0.25rem 0.75rem',
                                borderRadius: '4px',
                                fontSize: '0.875rem',
                                backgroundColor: 'rgba(212, 175, 55, 0.12)',
                                color: '#87592a',
                                border: '1px dashed rgba(212, 175, 55, 0.4)',
                                cursor: deliveryLoading === report.id ? 'wait' : 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {deliveryLoading === report.id ? '⏳…' : '📤 ' + tr('Marca come consegnato')}
                            </button>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button
                          onClick={() => handleDownloadPdf(report.id)}
                          disabled={emailLoading !== null}
                          className="vx-btn vx-sm"
                          title={tr('Scarica PDF con questa sezione (testo, allegati e ordini del fornitore)')}
                        >
                          {emailLoading === `pdf-${report.id}` ? '⏳…' : '📄 PDF'}
                        </button>
                        <button
                          onClick={() => handleGenerateEmail(report.id, `${report.company?.name} - ${report.section}`)}
                          disabled={emailLoading !== null}
                          className="vx-btn vx-sm"
                          title={tr('Condividi PDF (apre il share sheet di sistema)')}
                        >
                          {emailLoading === `eml-${report.id}` ? '⏳…' : '✉️ ' + tr('Condividi')}
                        </button>
                        <button
                          onClick={() => handleOutlookDraft(report.id)}
                          disabled={emailLoading !== null}
                          className="vx-btn vx-sm"
                          title={tr('Crea una bozza in Outlook con questa sezione in PDF')}
                        >
                          {emailLoading === `outlook-${report.id}` ? '⏳…' : '📧 ' + tr('Bozza Outlook')}
                        </button>
                        <button
                          onClick={() => navigate(`/todos/new?visitReportId=${report.id}&clientId=${visit.client_id}&companyId=${report.company_id}&returnTo=/visits/${id}`)}
                          className="vx-btn vx-sm"
                        >
                          {tr('+ Attività')}
                        </button>
                        <button
                          onClick={() => navigate(`/orders/new/${id}?supplierId=${report.company_id}`)}
                          className="vx-btn vx-sm"
                        >
                          {tr('+ Ordine')}
                        </button>
                        {reportOpportunities[report.id]?.length > 0 ? (
                          <button
                            onClick={() => navigate(`/opportunities/${reportOpportunities[report.id][0].id}`)}
                            className="vx-btn vx-sm"
                          >
                            {tr('Vedi opportunità →')}
                          </button>
                        ) : (
                          <button
                            onClick={() => navigate(`/opportunities/new?visitId=${id}&reportId=${report.id}&clientId=${visit.client_id}&companyId=${report.company_id}`)}
                            className="vx-btn vx-sm"
                          >
                            {tr('+ Opportunità')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <p className="vx-prose" style={{ marginTop: '1.25rem' }}>{report.content}</p>
                  {/* Attachments section - always show for upload capability */}
                  <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--color-border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <h4 style={{ margin: 0 }}>
                        {tr('Allegati ({n})', { n: report.attachments?.length || 0 })}
                        {uploadingReportId === report.id && <span style={{ fontSize: '0.75rem', color: 'var(--color-info)', marginLeft: '0.5rem' }}>⏳ {tr('Caricamento in corso...')}</span>}
                      </h4>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <button
                          onClick={() => setPasteTargetReportId(pasteTargetReportId === report.id ? null : report.id)}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontSize: '0.8rem',
                            color: pasteTargetReportId === report.id ? '#fff' : '#666',
                            backgroundColor: pasteTargetReportId === report.id ? 'var(--color-info)' : 'transparent',
                            padding: '4px 10px', border: `1px ${pasteTargetReportId === report.id ? 'solid var(--color-info)' : 'dashed var(--color-border)'}`, borderRadius: '4px',
                          }}
                          title={pasteTargetReportId === report.id ? tr('Ora incolla con ⌘+V') : tr('Clicca per abilitare l\'incolla')}
                        >
                          📋 {pasteTargetReportId === report.id ? tr('⌘+V per incollare') : tr('Incolla')}
                        </button>
                        <label
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontSize: '0.8rem', color: 'var(--color-info)', padding: '4px 10px', border: '1px dashed var(--color-border)', borderRadius: '4px' }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                          </svg>
                          {tr('+ Aggiungi file')}
                          <input type="file" multiple style={{ display: 'none' }} onChange={async (e) => {
                            const files = e.target.files;
                            if (!files || !visit) return;
                            await uploadFilesToReport(report.id, Array.from(files));
                        }} />
                      </label>
                      </div>
                    </div>
                    {report.attachments && report.attachments.length > 0 && (
                      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                        {report.attachments.map((att: any) => (
                          <li key={att.id} style={{ marginBottom: '0.5rem', fontSize: '0.875rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                            </svg>
                            <span style={{ flex: 1 }}>{att.filename}</span>
                            {att.file_size && <span style={{ fontSize: '0.75rem', color: '#999' }}>({(att.file_size / 1024 / 1024).toFixed(1)} MB)</span>}
                            <a
                              href="#"
                              onClick={(e) => { e.preventDefault(); openSignedLink(() => apiService.getReportAttachmentLink(visit!.id, report.id, att.id, 'preview')); }}
                              style={{ fontSize: '0.8rem', color: 'var(--color-info)', textDecoration: 'none', padding: '2px 8px', border: '1px solid var(--color-info)', borderRadius: '4px' }}
                            >
                              {tr('Apri')}
                            </a>
                            <a
                              href="#"
                              onClick={(e) => { e.preventDefault(); downloadSignedLink(() => apiService.getReportAttachmentLink(visit!.id, report.id, att.id, 'download'), att.filename); }}
                              style={{ fontSize: '0.8rem', color: '#fff', textDecoration: 'none', padding: '2px 8px', backgroundColor: 'var(--color-info)', borderRadius: '4px' }}
                            >
                              {tr('Scarica')}
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {reportTasks.length > 0 && (
                    <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--color-border)' }}>
                      <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.85rem' }}>{tr('Attività ({n})', { n: reportTasks.length })}</h4>
                      <TaskTable tasks={reportTasks} onNavigate={handleTaskNavigate} />
                    </div>
                  )}
                  {/* Orders for this supplier */}
                  {(() => {
                    const reportOrders = getOrdersForReport(report.company_id);
                    return reportOrders.length > 0 ? (
                      <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--color-border)' }}>
                        <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.85rem' }}>{tr('Ordini ({n})', { n: reportOrders.length })}</h4>
                        <div style={{ display: 'grid', gap: '0.75rem' }}>
                          {reportOrders.map((order) => (
                            <div
                              key={order.id}
                              style={{ background: '#fafafa', border: '1px solid #e8e8e8', borderRadius: '6px', padding: '1rem', cursor: 'pointer', transition: 'box-shadow 0.2s' }}
                              onClick={() => navigate(`/orders/${order.id}/edit`)}
                              onMouseEnter={(e) => (e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)')}
                              onMouseLeave={(e) => (e.currentTarget.style.boxShadow = 'none')}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div>
                                  <p style={{ margin: 0, fontWeight: '600', fontSize: '0.9rem' }}>{tr('Ordine #{id}', { id: order.id.substring(0, 8) })}</p>
                                  <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#666' }}>
                                    {tr('Data')}: {new Date(order.order_date).toLocaleDateString('it-IT')} | {tr('Pagamento')}: {order.payment_method} | {tr('Stato')}: {order.status || 'draft'}
                                  </p>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                  <span style={{ fontSize: '0.8rem', color: 'var(--color-info)', fontWeight: '600' }}>{tr('Apri')} →</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null;
                  })()}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(visit.direct_attachments && visit.direct_attachments.length > 0) && (
        <div style={{ marginBottom: '2rem' }}>
          <h2>{tr('Allegati dell\'incontro ({n})', { n: visit.direct_attachments.length })}</h2>
          <div style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '1.5rem' }}>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {visit.direct_attachments.map((att: any) => (
                <li key={att.id} style={{ marginBottom: '0.5rem', fontSize: '0.875rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                  </svg>
                  <span style={{ flex: 1 }}>{att.filename}</span>
                  {att.file_size && <span style={{ fontSize: '0.75rem', color: '#999' }}>({(att.file_size / 1024 / 1024).toFixed(1)} MB)</span>}
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res: any = await apiService.downloadVisitDirectAttachment(visit.id, att.id);
                        const url = res?.data?.url || res?.url;
                        if (url) window.open(url, '_blank', 'noopener,noreferrer');
                      } catch (e: any) {
                        alert(tr('Errore: {msg}', { msg: e?.message || tr('sconosciuto') }));
                      }
                    }}
                    style={{ fontSize: '0.8rem', color: '#fff', background: 'var(--color-info)', border: 'none', padding: '2px 10px', borderRadius: '4px', cursor: 'pointer' }}
                  >
                    {tr('Apri')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {visitLevelTasks.length > 0 && (
        <div style={{ marginBottom: '2rem' }}>
          <h2>{tr('Attività dell\'incontro')}</h2>
          <div style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '2rem' }}>
            <TaskTable tasks={visitLevelTasks} onNavigate={handleTaskNavigate} />
          </div>
        </div>
      )}

      {unmatchedOrders.length > 0 && (
        <div style={{ marginBottom: '2rem' }}>
          <h2>{tr('Altri ordini')}</h2>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {unmatchedOrders.map((order) => (
              <div
                key={order.id}
                style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '1.5rem', cursor: 'pointer', transition: 'box-shadow 0.2s' }}
                onClick={() => navigate(`/orders/${order.id}/edit`)}
                onMouseEnter={(e) => (e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)')}
                onMouseLeave={(e) => (e.currentTarget.style.boxShadow = 'none')}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <p style={{ margin: 0, fontWeight: '600' }}>{order.supplier_name || tr('Fornitore')} - {tr('Ordine #{id}', { id: order.id.substring(0, 8) })}</p>
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: '#666' }}>{tr('Data')}: {new Date(order.order_date).toLocaleDateString('it-IT')} | {tr('Pagamento')}: {order.payment_method}</p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontSize: '0.8rem', color: 'var(--color-info)', fontWeight: '600' }}>{tr('Apri')} →</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Offers section */}
      <div style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0 }}>{tr('Offerte ({n})', { n: offers.length })}</h2>
          <button
            onClick={() => navigate(`/offers/new?visitId=${id}&clientId=${visit.client_id}`)}
            className="vx-btn vx-sm"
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

      <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--color-border)' }}>
        <button
          onClick={() => navigate(`/visits/${id}/edit`)}
          className="vx-btn vx-primary"
        >
          {tr('Modifica')}
        </button>
      </div>

      {id && <ChangeHistory entityType="visits" entityId={id} />}
    </div>
  );
};
