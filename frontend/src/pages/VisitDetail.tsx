import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink, downloadSignedLink } from '../utils/openSignedLink';
import { config } from '../config';
import { Visit, VisitReport, CustomerOrder, TodoItem } from '../types';
import { decodeMetadata, filterDisplayReports } from '../utils/visitMetadata';
import { compressImages } from '../utils/compressImage';
import { openEmailWithPdf } from '../utils/openEmailWithPdf';
import '../styles/ProjectDetail.css';
import '../styles/Visits.css';
import { fmtNum } from '../utils/numberFormat';
import { ChangeHistory } from '../components/ChangeHistory';
import { tr } from '../i18n';
import { useAuth } from '../context/AuthContext';

type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'completed';
const STATUS_CONFIG: Record<TaskStatus, { label: string; dot: string }> = {
  todo:        { label: 'Da fare',       dot: '#A46F37' },
  in_progress: { label: 'In corso', dot: '#6F303A' },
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
    <span className="pd-status" style={{ color: conf.dot, background: `${conf.dot}1F`, whiteSpace: 'nowrap' }}>
      <i />
      {tr(STATUS_CONFIG[status].label)}
    </span>
  );
};

// Read-only task table
const TaskTable: React.FC<{ tasks: TodoItem[]; onNavigate: (taskId: string) => void }> = ({ tasks, onNavigate }) => {
  if (tasks.length === 0) return null;
  return (
    <div className="vd-table-wrap">
      <table className="vd-table">
        <thead>
          <tr>
            <th>{tr('Attività')}</th>
            <th>{tr('Assegnata a')}</th>
            <th>{tr('Scadenza')}</th>
            <th>{tr('Stato')}</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map(t => (
            <tr key={t.id} onDoubleClick={() => onNavigate(t.id)}>
              <td className="vd-task-title">{t.title}</td>
              <td style={{ fontSize: '0.8rem' }}>{t.assigned_to_user?.name || '-'}</td>
              <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{t.due_date ? new Date(t.due_date).toLocaleDateString('it-IT') : '-'}</td>
              <td><TaskStatusPill task={t} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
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

const Field: React.FC<{ label: string; value: string; children?: React.ReactNode }> = ({ label, value, children }) => {
  const hasChildren = !!children;
  const empty = !hasChildren && (!value || value === '-');
  return (
    <div className="pd-field">
      <span className="pd-field-label">{label}</span>
      <span className={`pd-field-value${empty ? ' empty' : ''}`} style={{ whiteSpace: 'pre-wrap' }}>{hasChildren ? children : (value || '—')}</span>
    </div>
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
  const { user } = useAuth();
  // Supplier details are changed by administrators only (as in the Suppliers page)
  const canEditSuppliers = user?.role === 'admin' || user?.role === 'master_admin';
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
  if (!visit) return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--pantone-spice-route)' }}>{tr('Incontro non trovato')}</div>;

  const statusConf = VISIT_STATUS_CONFIG[visit.status as VisitStatus] || VISIT_STATUS_CONFIG.scheduled;
  const v: any = visit;
  const visitDate = new Date(visit.visit_date).toLocaleDateString('it-IT');
  const meetingLabel = visit.meeting_type === 'call' ? '📞 ' + tr('Chiamata') : visit.meeting_type === 'video_call' ? '📹 ' + tr('Videochiamata') : '🏢 ' + tr('Di persona');
  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);
  const REPORT_ACCENTS = [P, SPICE, SUDAN, TIGER, PALM];

  return (
    <div className="pd-page vd-page">
      <button className="pd-back" onClick={() => navigate('/visits')}>{tr('← Torna agli incontri con i clienti')}</button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main vd-hero-id">
          <div className="pd-hero-avatar" aria-hidden>{(visit.client?.name || '?').charAt(0)}</div>
          <div style={{ minWidth: 0 }}>
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{visitDate}</span>
              <span className="pd-status" style={{ color: statusConf.color, background: `${statusConf.color}1F` }}><i />{tr(statusConf.label)}</span>
              <span className="pd-chip">{meetingLabel}</span>
            </div>
            <h1 className="pd-title">{visit.client?.name || tr('Incontro con il cliente')}</h1>
            <p className="pd-subtitle">{[tr('Incontro con il cliente'), visit.client?.country].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="vd-actions">
          <button
            onClick={() => handleDownloadPdf()}
            disabled={emailLoading !== null}
            className="pd-btn pd-btn-sm"
            title={tr('Scarica PDF con il report dell\'intera visita')}
          >
            {emailLoading === 'pdf-all' ? '⏳…' : '📄 PDF'}
          </button>
          <button
            onClick={() => handleGenerateEmail()}
            disabled={emailLoading !== null}
            className="pd-btn pd-btn-sm"
            title={tr('Condividi PDF (apre il share sheet di sistema)')}
          >
            {emailLoading === 'eml-all' ? '⏳…' : '✉️ ' + tr('Condividi')}
          </button>
          <button
            onClick={() => handleOutlookDraft()}
            disabled={emailLoading !== null}
            className="pd-btn pd-btn-sm"
            title={tr('Crea una bozza in Outlook con il PDF allegato')}
          >
            {emailLoading === 'outlook-all' ? '⏳…' : '📧 ' + tr('Bozza Outlook')}
          </button>
          <button
            onClick={() => navigate(`/todos/new?visitId=${id}&clientId=${visit.client_id}&returnTo=/visits/${id}`)}
            className="pd-btn pd-btn-sm"
          >
            {tr('+ Attività')}
          </button>
          <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/visits/${id}/edit`)}>{tr('Modifica')}</button>
        </div>
      </header>

      {error && <div className="vd-alert err">{error}</div>}
      {successMsg && <div className="vd-alert ok">{successMsg}</div>}

      {/* Key figures */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent(P)}>
          <span>{tr('Data')}</span>
          <strong>{visitDate}</strong>
        </div>
        <div className="pd-kpi" style={accent(SPICE)}>
          <span>{tr('Report per fornitore')}</span>
          <strong>{displayReports.length}</strong>
        </div>
        <div className="pd-kpi" style={accent(PALM)}>
          <span>{tr('Attività')}</span>
          <strong>{allTasks.length}</strong>
        </div>
        <div className="pd-kpi" style={accent(AQUA)}>
          <span>{tr('Offerte')}</span>
          <strong>{offers.length}</strong>
        </div>
      </div>

      <div className="pd-grid">
        <Card title={tr('Dettagli incontro')} accent={P} icon="◆">
          <div className="pd-fields">
            <Field label={tr('Cliente')} value={visit.client?.name || ''}>
              <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <span>{visit.client?.name || '—'}</span>
                {visit.client_id && (
                  <button
                    type="button"
                    className="pd-btn pd-btn-sm"
                    onClick={() => navigate(`/contacts/${visit.client_id}/edit?back=${encodeURIComponent('/visits')}&focus=${id}`)}
                    title={tr('Modifica anagrafica cliente')}
                  >
                    ✎ {tr('Modifica anagrafica')}
                  </button>
                )}
              </span>
            </Field>
            <Field label={tr('Visitato da')} value={visit.visited_by_user?.name || ''} />
            <Field label={tr('Tipo di incontro')} value={meetingLabel} />
            {visit.client?.country && <Field label={tr('Paese')} value={visit.client.country} />}
            {v.participants && <Field label={tr('Partecipanti all\'incontro')} value={v.participants} />}
          </div>
        </Card>

        <Card title={tr('Collegamenti')} accent={SPICE} icon="●">
          <div className="pd-fields">
            <Field label={tr('Viaggio')} value="">
              {v.trip && <a className="vd-link" href={`/trips/${v.trip.id}`} onClick={e => { e.preventDefault(); navigate(`/trips/${v.trip.id}`); }}>{v.trip.name || tr('Viaggio')}{v.trip.destination ? ` · ${v.trip.destination}` : ''}</a>}
            </Field>
            <Field label={tr('Progetto')} value="">
              {v.project && <a className="vd-link" href={`/projects/${v.project.id}`} onClick={e => { e.preventDefault(); navigate(`/projects/${v.project.id}`); }}>{v.project.project_code ? `${v.project.project_code} · ` : ''}{v.project.project_name || tr('Progetto #{n}', { n: v.project.project_number })}</a>}
            </Field>
          </div>
        </Card>

        {visitMetadata && (
          <Card title={tr('Esito')} accent={PALM} icon="▲" wide>
            <div className="pd-fields vd-fields-4">
              {visitMetadata.location && <Field label={tr('Luogo')} value={visitMetadata.location} />}
              {visitMetadata.purpose && <Field label={tr('Scopo')} value={visitMetadata.purpose} />}
              {visitMetadata.outcome && <Field label={tr('Esito')} value={visitMetadata.outcome} />}
              {visitMetadata.nextAction && <Field label={tr('Prossima azione')} value={visitMetadata.nextAction} />}
              {visitMetadata.followUpRequired && <Field label={tr('Follow-up')} value=""><span className="vd-warn">{tr('Necessario')}</span></Field>}
            </div>
          </Card>
        )}

        {visit.preparation && (
          <Card title={tr('Preparazione / Note pre-incontro')} accent={SUDAN} icon="✎" wide>
            <p className="pd-note">{visit.preparation}</p>
          </Card>
        )}
      </div>

      {displayReports.map((report, idx) => {
        const reportTasks = getTasksForReport(report.id);
        const reportOrders = getOrdersForReport(report.company_id);
        const statusTone = report.status === 'draft' ? 'pause' : report.status === 'submitted' ? 'stop' : 'ok';
        return (
          <section key={report.id} className="pd-panel" style={accent(REPORT_ACCENTS[idx % REPORT_ACCENTS.length])}>
            <div className="vd-report-head">
              <div className="vd-report-id">
                <div className="vd-avatar">{(report.company?.name || '?').charAt(0)}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="vd-report-company">{report.company?.name}</div>
                  <h2 className="vd-report-title">{report.section}</h2>
                </div>
              </div>
              <div className="vd-chips">
                <span className={`pd-status ${statusTone}`}><i />{report.status}</span>
                {report.delivered_at ? (
                  <button
                    onClick={() => handleToggleDelivery(report.id, true)}
                    disabled={deliveryLoading === report.id}
                    title={tr('Click per annullare la consegna')}
                    className="pd-chip vd-chip-btn delivered"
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
                    className="pd-chip vd-chip-btn pending"
                  >
                    {deliveryLoading === report.id ? '⏳…' : '📤 ' + tr('Marca come consegnato')}
                  </button>
                )}
              </div>
            </div>

            <div className="vd-toolbar">
              <button
                onClick={() => handleDownloadPdf(report.id)}
                disabled={emailLoading !== null}
                className="pd-btn pd-btn-sm"
                title={tr('Scarica PDF con questa sezione (testo, allegati e ordini del fornitore)')}
              >
                {emailLoading === `pdf-${report.id}` ? '⏳…' : '📄 PDF'}
              </button>
              <button
                onClick={() => handleGenerateEmail(report.id, `${report.company?.name} - ${report.section}`)}
                disabled={emailLoading !== null}
                className="pd-btn pd-btn-sm"
                title={tr('Condividi PDF (apre il share sheet di sistema)')}
              >
                {emailLoading === `eml-${report.id}` ? '⏳…' : '✉️ ' + tr('Condividi')}
              </button>
              <button
                onClick={() => handleOutlookDraft(report.id)}
                disabled={emailLoading !== null}
                className="pd-btn pd-btn-sm"
                title={tr('Crea una bozza in Outlook con questa sezione in PDF')}
              >
                {emailLoading === `outlook-${report.id}` ? '⏳…' : '📧 ' + tr('Bozza Outlook')}
              </button>
              <button
                onClick={() => navigate(`/todos/new?visitReportId=${report.id}&clientId=${visit.client_id}&companyId=${report.company_id}&returnTo=/visits/${id}`)}
                className="pd-btn pd-btn-sm"
              >
                {tr('+ Attività')}
              </button>
              <button
                onClick={() => navigate(`/orders/new/${id}?supplierId=${report.company_id}`)}
                className="pd-btn pd-btn-sm"
              >
                {tr('+ Ordine')}
              </button>
              {canEditSuppliers && report.company_id && (
                <button
                  onClick={() => navigate(`/companies?edit=${report.company_id}&back=${encodeURIComponent('/visits')}&focus=${id}`)}
                  className="pd-btn pd-btn-sm"
                  title={tr('Modifica anagrafica fornitore')}
                >
                  ✎ {tr('Anagrafica fornitore')}
                </button>
              )}
              {reportOpportunities[report.id]?.length > 0 ? (
                <button
                  onClick={() => navigate(`/opportunities/${reportOpportunities[report.id][0].id}`)}
                  className="pd-btn pd-btn-sm"
                >
                  {tr('Vedi opportunità →')}
                </button>
              ) : (
                <button
                  onClick={() => navigate(`/opportunities/new?visitId=${id}&reportId=${report.id}&clientId=${visit.client_id}&companyId=${report.company_id}`)}
                  className="pd-btn pd-btn-sm"
                >
                  {tr('+ Opportunità')}
                </button>
              )}
            </div>

            <div className="vd-text-box"><p className="vd-prose">{report.content}</p></div>

            {/* Attachments section - always show for upload capability */}
            <div className="vd-sub">
              <div className="vd-sub-head">
                <h4 className="vd-sub-title">
                  {tr('Allegati ({n})', { n: report.attachments?.length || 0 })}
                  {uploadingReportId === report.id && <em>⏳ {tr('Caricamento in corso...')}</em>}
                </h4>
                <div className="vd-sub-actions">
                  <button
                    onClick={() => setPasteTargetReportId(pasteTargetReportId === report.id ? null : report.id)}
                    className={`vd-ghost${pasteTargetReportId === report.id ? ' on' : ''}`}
                    title={pasteTargetReportId === report.id ? tr('Ora incolla con ⌘+V') : tr('Clicca per abilitare l\'incolla')}
                  >
                    📋 {pasteTargetReportId === report.id ? tr('⌘+V per incollare') : tr('Incolla')}
                  </button>
                  <label className="vd-ghost">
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
                <div className="pd-list">
                  {report.attachments.map((att: any) => (
                    <div key={att.id} className="pd-row pd-row-static">
                      <div>
                        <strong>📎 {att.filename}</strong>
                        {att.file_size && <small>{(att.file_size / 1024 / 1024).toFixed(1)} MB</small>}
                      </div>
                      <div className="vd-file-actions">
                        <a
                          href="#"
                          className="vd-textbtn"
                          onClick={(e) => { e.preventDefault(); openSignedLink(() => apiService.getReportAttachmentLink(visit!.id, report.id, att.id, 'preview')); }}
                        >
                          {tr('Apri')}
                        </a>
                        <a
                          href="#"
                          className="pd-btn pd-btn-primary pd-btn-sm"
                          style={{ textDecoration: 'none' }}
                          onClick={(e) => { e.preventDefault(); downloadSignedLink(() => apiService.getReportAttachmentLink(visit!.id, report.id, att.id, 'download'), att.filename); }}
                        >
                          {tr('Scarica')}
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {reportTasks.length > 0 && (
              <div className="vd-sub">
                <h4 className="vd-sub-title" style={{ marginBottom: '0.4rem' }}>{tr('Attività ({n})', { n: reportTasks.length })}</h4>
                <TaskTable tasks={reportTasks} onNavigate={handleTaskNavigate} />
              </div>
            )}

            {/* Orders for this supplier */}
            {reportOrders.length > 0 && (
              <div className="vd-sub">
                <h4 className="vd-sub-title" style={{ marginBottom: '0.6rem' }}>{tr('Ordini ({n})', { n: reportOrders.length })}</h4>
                <div className="pd-list">
                  {reportOrders.map((order) => (
                    <button key={order.id} className="pd-row" onClick={() => navigate(`/orders/${order.id}/edit`)}>
                      <div>
                        <strong>{tr('Ordine #{id}', { id: order.id.substring(0, 8) })}</strong>
                        <small>{tr('Data')}: {new Date(order.order_date).toLocaleDateString('it-IT')} · {tr('Pagamento')}: {order.payment_method} · {tr('Stato')}: {order.status || 'draft'}</small>
                      </div>
                      <span className="pd-row-amount"><span className="pd-row-go">{tr('Apri')} →</span></span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        );
      })}

      {(visit.direct_attachments && visit.direct_attachments.length > 0) && (
        <section className="pd-panel" style={accent(TIGER)}>
          <div className="pd-panel-head"><h2>{tr('Allegati dell\'incontro ({n})', { n: visit.direct_attachments.length })}</h2></div>
          <div className="pd-list">
            {visit.direct_attachments.map((att: any) => (
              <div key={att.id} className="pd-row pd-row-static">
                <div>
                  <strong>📎 {att.filename}</strong>
                  {att.file_size && <small>{(att.file_size / 1024 / 1024).toFixed(1)} MB</small>}
                </div>
                <div className="vd-file-actions">
                  <button
                    type="button"
                    className="pd-btn pd-btn-primary pd-btn-sm"
                    onClick={async () => {
                      try {
                        const res: any = await apiService.downloadVisitDirectAttachment(visit.id, att.id);
                        const url = res?.data?.url || res?.url;
                        if (url) window.open(url, '_blank', 'noopener,noreferrer');
                      } catch (e: any) {
                        alert(tr('Errore: {msg}', { msg: e?.message || tr('sconosciuto') }));
                      }
                    }}
                  >
                    {tr('Apri')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {visitLevelTasks.length > 0 && (
        <section className="pd-panel" style={accent(PALM)}>
          <div className="pd-panel-head"><h2>{tr('Attività dell\'incontro')}</h2></div>
          <TaskTable tasks={visitLevelTasks} onNavigate={handleTaskNavigate} />
        </section>
      )}

      {unmatchedOrders.length > 0 && (
        <section className="pd-panel" style={accent(SUDAN)}>
          <div className="pd-panel-head"><h2>{tr('Altri ordini')}</h2></div>
          <div className="pd-list">
            {unmatchedOrders.map((order) => (
              <button key={order.id} className="pd-row" onClick={() => navigate(`/orders/${order.id}/edit`)}>
                <div>
                  <strong>{order.supplier_name || tr('Fornitore')} · {tr('Ordine #{id}', { id: order.id.substring(0, 8) })}</strong>
                  <small>{tr('Data')}: {new Date(order.order_date).toLocaleDateString('it-IT')} · {tr('Pagamento')}: {order.payment_method}</small>
                </div>
                <span className="pd-row-amount"><span className="pd-row-go">{tr('Apri')} →</span></span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Offers section */}
      <section className="pd-panel" style={accent(AQUA)}>
        <div className="pd-panel-head">
          <h2>{tr('Offerte ({n})', { n: offers.length })}</h2>
          <button
            onClick={() => navigate(`/offers/new?visitId=${id}&clientId=${visit.client_id}`)}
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

      {id && <ChangeHistory entityType="visits" entityId={id} />}
    </div>
  );
};
