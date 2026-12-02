import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { downloadBlob } from '../utils/downloadBlob';
import { openEmailWithPdf } from '../utils/openEmailWithPdf';
import { useAuth } from '../context/AuthContext';
import '../styles/ProjectDetail.css';
import '../styles/Reports.css';
import { fmtNum } from '../utils/numberFormat';
import { useT, tr } from '../i18n';

type TabKey = 'visits' | 'clients' | 'showrooms' | 'projects' | 'claims' | 'orders' | 'company-visits' | 'tasks';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'visits', label: 'Incontri clienti' },
  { key: 'clients', label: 'Clienti' },
  { key: 'showrooms', label: 'Showrooms' },
  { key: 'projects', label: 'Progetti' },
  { key: 'claims', label: 'Reclami' },
  { key: 'orders', label: 'Ordini' },
  { key: 'company-visits', label: 'Incontri fornitori' },
  { key: 'tasks', label: 'Attività' },
];

const formatDate = (d: string) => {
  try { return new Date(d).toLocaleDateString('it-IT'); } catch { return d; }
};

export const Reports: React.FC = () => {
  const { t } = useT();
  const { user } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';

  const [activeTab, setActiveTab] = useState<TabKey>('visits');
  const [data, setData] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [emailExporting, setEmailExporting] = useState(false);
  const [outlookExporting, setOutlookExporting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');

  // Reference data for filters
  const [clients, setClients] = useState<any[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);

  // Filters per tab
  const [filters, setFilters] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!successMsg) return;
    const t = setTimeout(() => setSuccessMsg(''), 7000);
    return () => clearTimeout(t);
  }, [successMsg]);

  useEffect(() => {
    const loadRefs = async () => {
      try {
        const [cRes, coRes] = await Promise.all([
          apiService.getClients(),
          apiService.getCompanies(),
        ]);
        if (cRes.success) setClients(cRes.data || []);
        if (coRes.success) setCompanies(coRes.data || []);
        try {
          const uRes = await (apiService as any).getUsers?.();
          if (uRes?.success) setUsers(uRes.data || []);
        } catch {}
      } catch {}
    };
    loadRefs();
  }, []);

  useEffect(() => {
    setFilters({});
    setData([]);
  }, [activeTab]);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      let res: any;
      switch (activeTab) {
        case 'visits':
          res = await apiService.getVisits({
            client_id: filters.clientId || undefined,
            company_id: filters.companyId || undefined,
            user_id: filters.userId || undefined,
            status: filters.status || undefined,
          });
          break;
        case 'clients':
          res = await apiService.getClients();
          break;
        case 'showrooms':
          res = await apiService.getShowrooms({
            clientId: filters.clientId || undefined,
            companyId: filters.companyId || undefined,
            status: filters.status || undefined,
            area: filters.area || undefined,
          });
          break;
        case 'projects':
          res = await apiService.getProjects({
            supplier_id: filters.companyId || undefined,
            client_id: filters.clientId || undefined,
            status: filters.status || undefined,
            country: filters.country || undefined,
          });
          break;
        case 'claims':
          res = await apiService.getClaims({
            client_id: filters.clientId || undefined,
            company_id: filters.companyId || undefined,
            status: filters.status || undefined,
          });
          break;
        case 'orders':
          res = await apiService.getOrders({
            client_id: filters.clientId || undefined,
            status: filters.status || undefined,
          });
          break;
        case 'company-visits':
          res = await apiService.getCompanyVisits({
            companyId: filters.companyId || undefined,
            status: filters.status || undefined,
          });
          break;
        case 'tasks':
          res = await apiService.getTodos({
            clientId: filters.clientId || undefined,
            companyId: filters.companyId || undefined,
            status: filters.status || undefined,
            assignedToUserId: filters.assignedTo || undefined,
          });
          break;
      }
      const items = Array.isArray(res?.data) ? res.data : [];
      // Apply date range filter client-side if set
      let filtered = items;
      if (filters.startDate) {
        const start = new Date(filters.startDate);
        filtered = filtered.filter((item: any) => {
          const d = item.visit_date || item.date || item.order_date || item.created_at;
          return d && new Date(d) >= start;
        });
      }
      if (filters.endDate) {
        const end = new Date(filters.endDate);
        filtered = filtered.filter((item: any) => {
          const d = item.visit_date || item.date || item.order_date || item.created_at;
          return d && new Date(d) <= end;
        });
      }
      // Client-side supplier filter for visits (filter reports by company)
      if (activeTab === 'visits' && filters.companyId) {
        filtered = filtered
          .map((v: any) => ({ ...v, reports: (v.reports || []).filter((r: any) => r.company_id === filters.companyId) }))
          .filter((v: any) => v.reports && v.reports.length > 0);
      }
      // Client-side country/role filter for clients
      if (activeTab === 'clients' && filters.country) {
        filtered = filtered.filter((c: any) => c.country === filters.country);
      }
      if (activeTab === 'clients' && filters.role) {
        filtered = filtered.filter((c: any) => (c.role || 'cliente') === filters.role);
      }
      setData(filtered);
      // All rows selected by default whenever data refreshes
      setSelectedIds(new Set(filtered.map((item: any) => item.id)));
    } catch (err) {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTab]);

  const handleApplyFilters = () => loadData();

  const handleExport = async (format: 'pdf' | 'excel') => {
    if (data.length === 0) { setError(tr('Nessun dato da esportare')); return; }
    setExporting(true);
    setError('');
    try {
      let blob: Blob;
      const f = { ...filters };
      switch (activeTab) {
        case 'visits': {
          // Pass only the IDs of selected rows so deselected visits are excluded
          const ids = Array.from(selectedIds);
          blob = format === 'pdf'
            ? await apiService.exportVisitsPdf({ ...f, visitIds: ids })
            : await apiService.exportVisitsExcel({ ...f, visitIds: ids });
          break;
        }
        case 'clients':
          blob = format === 'pdf'
            ? await apiService.exportClientsPdf(f)
            : await apiService.exportClientsExcel(f);
          break;
        case 'showrooms':
          blob = format === 'pdf'
            ? await apiService.exportShowroomsPdf(f)
            : await apiService.exportShowroomsExcel(f);
          break;
        case 'projects':
          blob = format === 'pdf'
            ? await apiService.exportProjectsPdf(f)
            : await apiService.exportProjectsExcel(f);
          break;
        case 'claims':
          blob = format === 'pdf'
            ? await apiService.exportClaimsPdf(f)
            : await apiService.exportClaimsExcel(f);
          break;
        case 'orders':
          blob = format === 'pdf'
            ? await apiService.exportFilteredOrdersPdf(f)
            : await apiService.exportFilteredOrdersExcel(f);
          break;
        case 'company-visits':
          blob = format === 'pdf'
            ? await apiService.exportCompanyVisitsPdf(f)
            : await apiService.exportCompanyVisitsExcel(f);
          break;
        case 'tasks':
          blob = format === 'pdf'
            ? await apiService.exportTasksPdf(f)
            : await apiService.exportTasksExcel(f);
          break;
        default:
          return;
      }
      const ext = format === 'pdf' ? 'pdf' : 'xlsx';
      downloadBlob(blob, `${activeTab}-report-${Date.now()}.${ext}`);
    } catch (err) {
      setError(tr('Errore nell\'esportazione {format}', { format: format.toUpperCase() }));
    } finally {
      setExporting(false);
    }
  };

  const handleEmailExport = async () => {
    if (activeTab !== 'visits' || selectedIds.size === 0) return;

    // 1. Calcola subject + copia clipboard SUBITO, prima del fetch PDF.
    //    Se aspettiamo dopo l'await, Safari perde il gesto utente e rifiuta writeText.
    //
    //    Logica subject:
    //    - 1 sola visita selezionata → usa la sua data e il suo cliente
    //    - Più visite → usa data di oggi + filtro cliente/fornitore se impostato
    const selectedVisits = data.filter((v: any) => selectedIds.has(v.id));
    let dateStr = new Date().toISOString().slice(0, 10);
    let entityName: string | undefined;

    if (selectedVisits.length === 1) {
      const v = selectedVisits[0];
      if (v.visit_date) {
        dateStr = new Date(v.visit_date).toISOString().slice(0, 10);
      }
      entityName = v.client?.name;
    } else {
      const clientName = clients.find((c: any) => c.id === filters.clientId)?.name;
      const companyName = companies.find((c: any) => c.id === filters.companyId)?.name;
      entityName = clientName || companyName;
    }

    const subject = entityName ? `${dateStr} Report "${entityName}"` : `${dateStr} Report Visite`;
    try { await navigator.clipboard.writeText(subject); }
    catch (e) { console.warn('[handleEmailExport] clipboard.writeText failed:', e); }

    setEmailExporting(true);
    setError('');
    try {
      const ids = Array.from(selectedIds);
      const blob = await apiService.exportVisitsPdf({ ...filters, visitIds: ids });
      const pdfFilename = `${subject.replace(/[/\\:*?<>|]/g, '')}.pdf`;
      await openEmailWithPdf(blob, pdfFilename, subject);
    } catch (err) {
      setError(tr('Errore condivisione'));
    } finally {
      setEmailExporting(false);
    }
  };

  // Create an Outlook draft from the selected visits (combined PDF attached).
  const handleOutlookDraftMulti = async () => {
    if (activeTab !== 'visits' || selectedIds.size === 0) return;
    setOutlookExporting(true);
    setError('');
    setSuccessMsg('');
    try {
      const ids = Array.from(selectedIds);
      const res = await apiService.createOutlookDraftMulti({
        visitIds: ids,
        clientId: filters.clientId || undefined,
        companyId: filters.companyId || undefined,
        userId: filters.userId || undefined,
      });
      if (res.success) {
        setSuccessMsg((res.data?.count ?? ids.length) === 1 ? tr('✓ Bozza creata in Outlook con il PDF di {n} visita allegato. La trovi nella cartella "Bozze".', { n: res.data?.count ?? ids.length }) : tr('✓ Bozza creata in Outlook con il PDF di {n} visite allegato. La trovi nella cartella "Bozze".', { n: res.data?.count ?? ids.length }));
      } else {
        setError(res.error || tr('Errore creazione bozza Outlook'));
      }
    } catch (err: any) {
      const serverError = err?.response?.data?.error;
      if (err?.response?.status === 409 || serverError === 'OUTLOOK_NOT_CONNECTED') {
        if (window.confirm(tr('Outlook non è ancora collegato. Vuoi collegarlo ora nelle Impostazioni?'))) {
          navigate('/settings');
        }
      } else {
        setError(serverError || tr('Errore creazione bozza Outlook'));
      }
    } finally {
      setOutlookExporting(false);
    }
  };

  // Existing visits PDF export uses the old POST endpoint
  const exportVisitsPdf = async (f: any) => {
    const token = localStorage.getItem('token');
    const { default: axios } = await import('axios');
    const { config } = await import('../config');
    const response = await axios.post(`${config.API_BASE_URL}/visits/export-pdf`, {
      startDate: f.startDate || null,
      endDate: f.endDate || null,
      clientId: f.clientId || null,
      companyId: f.companyId || null,
      userId: f.userId || null,
    }, {
      headers: { Authorization: `Bearer ${token}` },
      responseType: 'blob',
    });
    return response.data;
  };

  // Patch apiService with missing methods
  if (!(apiService as any).exportVisitsPdf) {
    (apiService as any).exportVisitsPdf = exportVisitsPdf;
  }

  const countries = useMemo(() => {
    return [...new Set(clients.map((c: any) => c.country).filter(Boolean))].sort();
  }, [clients]);

  const areas = useMemo(() => {
    if (activeTab !== 'showrooms') return [];
    return [...new Set(data.map((s: any) => s.area).filter(Boolean))].sort();
  }, [data, activeTab]);

  const renderFilters = () => {
    const setF = (key: string, val: string) => setFilters(prev => ({ ...prev, [key]: val }));

    const dateFilters = (
      <>
        <div className="rpt-filter-group">
          <label>{tr('Data inizio')}</label>
          <input type="date" value={filters.startDate || ''} onChange={e => setF('startDate', e.target.value)} />
        </div>
        <div className="rpt-filter-group">
          <label>{tr('Data fine')}</label>
          <input type="date" value={filters.endDate || ''} onChange={e => setF('endDate', e.target.value)} />
        </div>
      </>
    );

    const clientFilter = (
      <div className="rpt-filter-group">
        <label>{tr('Cliente')}</label>
        <select value={filters.clientId || ''} onChange={e => setF('clientId', e.target.value)}>
          <option value="">{tr('Tutti i clienti')}</option>
          {clients.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
    );

    const companyFilter = (
      <div className="rpt-filter-group">
        <label>{tr('Fornitore')}</label>
        <select value={filters.companyId || ''} onChange={e => setF('companyId', e.target.value)}>
          <option value="">{tr('Tutti i fornitori')}</option>
          {companies.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
    );

    switch (activeTab) {
      case 'visits':
        return (
          <>
            {dateFilters}
            {clientFilter}
            {companyFilter}
            <div className="rpt-filter-group">
              <label>{tr('Stato')}</label>
              <select value={filters.status || ''} onChange={e => setF('status', e.target.value)}>
                <option value="">{tr('Tutti')}</option>
                <option value="scheduled">{tr('Programmato')}</option>
                <option value="completed">{tr('Completato')}</option>
                <option value="cancelled">{tr('Annullato')}</option>
              </select>
            </div>
          </>
        );
      case 'clients':
        return (
          <>
            <div className="rpt-filter-group">
              <label>{tr('Paese')}</label>
              <select value={filters.country || ''} onChange={e => setF('country', e.target.value)}>
                <option value="">{tr('Tutti i paesi')}</option>
                {countries.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="rpt-filter-group">
              <label>{tr('Tipo')}</label>
              <select value={filters.role || ''} onChange={e => setF('role', e.target.value)}>
                <option value="">{tr('Tutti i tipi')}</option>
                <option value="cliente">{tr('Cliente')}</option>
                <option value="developer">{tr('Developer')}</option>
                <option value="architetto-designer">{tr('Architetto/Designer')}</option>
              </select>
            </div>
          </>
        );
      case 'showrooms':
        return (
          <>
            {clientFilter}
            {companyFilter}
            <div className="rpt-filter-group">
              <label>{tr('Stato')}</label>
              <select value={filters.status || ''} onChange={e => setF('status', e.target.value)}>
                <option value="">{tr('Tutti')}</option>
                <option value="open">{tr('Aperto')}</option>
                <option value="closed">{tr('Chiuso')}</option>
                <option value="opening">{tr('In apertura')}</option>
              </select>
            </div>
            <div className="rpt-filter-group">
              <label>{tr('Area')}</label>
              <select value={filters.area || ''} onChange={e => setF('area', e.target.value)}>
                <option value="">{tr('Tutte le aree')}</option>
                {areas.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
          </>
        );
      case 'projects':
        return (
          <>
            {companyFilter}
            {clientFilter}
            <div className="rpt-filter-group">
              <label>{tr('Stato')}</label>
              <select value={filters.status || ''} onChange={e => setF('status', e.target.value)}>
                <option value="">{tr('Tutti')}</option>
                <option value="ATTIVO">{tr('Attivo')}</option>
                <option value="COMPLETATO">{tr('Completato')}</option>
                <option value="SOSPESO">{tr('Sospeso')}</option>
                <option value="CANCELLATO">{tr('Annullato')}</option>
              </select>
            </div>
            <div className="rpt-filter-group">
              <label>{tr('Paese')}</label>
              <select value={filters.country || ''} onChange={e => setF('country', e.target.value)}>
                <option value="">{tr('Tutti i paesi')}</option>
                {countries.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </>
        );
      case 'claims':
        return (
          <>
            {dateFilters}
            {clientFilter}
            {companyFilter}
            <div className="rpt-filter-group">
              <label>{tr('Stato')}</label>
              <select value={filters.status || ''} onChange={e => setF('status', e.target.value)}>
                <option value="">{tr('Tutti')}</option>
                <option value="open">{tr('Aperto')}</option>
                <option value="in_progress">{tr('In corso')}</option>
                <option value="resolved">{tr('Risolto')}</option>
                <option value="closed">{tr('Chiuso')}</option>
              </select>
            </div>
          </>
        );
      case 'orders':
        return (
          <>
            {dateFilters}
            {clientFilter}
            <div className="rpt-filter-group">
              <label>{tr('Stato')}</label>
              <select value={filters.status || ''} onChange={e => setF('status', e.target.value)}>
                <option value="">{tr('Tutti')}</option>
                <option value="draft">{tr('Bozza')}</option>
                <option value="confirmed">{tr('Confermato')}</option>
                <option value="completed">{tr('Completato')}</option>
              </select>
            </div>
          </>
        );
      case 'company-visits':
        return (
          <>
            {dateFilters}
            {companyFilter}
            <div className="rpt-filter-group">
              <label>{tr('Stato')}</label>
              <select value={filters.status || ''} onChange={e => setF('status', e.target.value)}>
                <option value="">{tr('Tutti')}</option>
                <option value="scheduled">{tr('Programmato')}</option>
                <option value="completed">{tr('Completato')}</option>
                <option value="cancelled">{tr('Annullato')}</option>
              </select>
            </div>
          </>
        );
      case 'tasks':
        return (
          <>
            {clientFilter}
            {companyFilter}
            <div className="rpt-filter-group">
              <label>{tr('Stato')}</label>
              <select value={filters.status || ''} onChange={e => setF('status', e.target.value)}>
                <option value="">{tr('Tutti')}</option>
                <option value="todo">{tr('Da fare')}</option>
                <option value="in_progress">{tr('In corso')}</option>
                <option value="done">{tr('Fatta')}</option>
              </select>
            </div>
          </>
        );
    }
  };

  const renderTable = () => {
    if (data.length === 0) return <div className="rpt-empty">{tr('Nessun dato trovato. Modifica i filtri e clicca Applica.')}</div>;

    switch (activeTab) {
      case 'visits': {
        const allChecked = data.length > 0 && data.every((v: any) => selectedIds.has(v.id));
        const someChecked = data.some((v: any) => selectedIds.has(v.id));
        const toggleAll = () => {
          if (allChecked) {
            setSelectedIds(new Set());
          } else {
            setSelectedIds(new Set(data.map((v: any) => v.id)));
          }
        };
        const toggleOne = (id: string) => {
          setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
          });
        };
        return (
          <table className="rpt-table">
            <thead>
              <tr>
                <th style={{ width: 36, textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={allChecked}
                    ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                    onChange={toggleAll}
                    title={tr('Seleziona / deseleziona tutto')}
                  />
                </th>
                <th>{tr('Data')}</th><th>{tr('Cliente')}</th><th>{tr('Venditore')}</th><th>{tr('Stato')}</th><th>{tr('Report')}</th><th>{tr('Consegna')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((v: any) => {
                // Calcolo dello stato di consegna aggregato per la visita
                const sectionReports = (v.reports || []).filter((r: any) => r.section !== '__metadata__');
                let deliveryLabel = '-';
                let deliveryColor = '#937D64';
                if (sectionReports.length > 0) {
                  const deliveredCount = sectionReports.filter((r: any) => r.delivered_at).length;
                  if (deliveredCount === 0) {
                    deliveryLabel = tr('Pronto');
                    deliveryColor = '#5F6330';
                  } else if (deliveredCount === sectionReports.length) {
                    deliveryLabel = tr('Consegnato completamente');
                    deliveryColor = '#5A2630';
                  } else {
                    deliveryLabel = tr('Parziale ({done}/{total})', { done: deliveredCount, total: sectionReports.length });
                    deliveryColor = '#87592a';
                  }
                }
                return (
                  <tr
                    key={v.id}
                    style={{ opacity: selectedIds.has(v.id) ? 1 : 0.4, cursor: 'pointer' }}
                    onClick={() => toggleOne(v.id)}
                  >
                    <td style={{ textAlign: 'center' }} onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={selectedIds.has(v.id)} onChange={() => toggleOne(v.id)} />
                    </td>
                    <td>{formatDate(v.visit_date)}</td>
                    <td>{v.client?.name || '-'}</td>
                    <td>{v.visited_by_user?.name || '-'}</td>
                    <td>{v.status}</td>
                    <td>{sectionReports.length}</td>
                    <td style={{ color: deliveryColor, fontWeight: 500, fontSize: '0.85rem' }}>{deliveryLabel}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      }
      case 'clients':
        return (
          <table className="rpt-table">
            <thead><tr><th>{tr('Nome')}</th><th>{tr('Paese')}</th><th>{tr('Città')}</th><th>{tr('Tipo')}</th><th>{tr('Contatti')}</th><th>{tr('Showroom')}</th></tr></thead>
            <tbody>
              {data.map((c: any) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.country}</td>
                  <td>{c.city || '-'}</td>
                  <td>{c.role || 'cliente'}</td>
                  <td>{c.contacts?.length || 0}</td>
                  <td>{c.has_showroom ? tr('Sì') : tr('No')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'showrooms':
        return (
          <table className="rpt-table">
            <thead><tr><th>{tr('Nome')}</th><th>{tr('Cliente')}</th><th>{tr('Fornitore')}</th><th>{tr('Stato')}</th><th>{tr('Tipo')}</th><th>{tr('Mq')}</th><th>{tr('Città')}</th><th>{tr('Area')}</th></tr></thead>
            <tbody>
              {data.map((s: any) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{s.client?.name || '-'}</td>
                  <td>{s.company?.name || '-'}</td>
                  <td>{s.status}</td>
                  <td>{s.type === 'shop_in_shop' ? tr('Shop in shop') : s.type === 'dedicated' ? tr('Dedicato') : '-'}</td>
                  <td>{s.sqm || '-'}</td>
                  <td>{s.city || '-'}</td>
                  <td>{s.area || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'projects':
        return (
          <table className="rpt-table">
            <thead><tr><th>#</th><th>{tr('Nome')}</th><th>{tr('Fornitore')}</th><th>{tr('Cliente')}</th><th>{tr('Stato')}</th><th>{tr('Paese')}</th><th>{tr('Tipo')}</th><th>{tr('Valore')}</th></tr></thead>
            <tbody>
              {data.map((p: any) => (
                <tr key={p.id}>
                  <td>{p.project_number}</td>
                  <td>{p.project_name || '-'}</td>
                  <td>{p.supplier?.name || '-'}</td>
                  <td>{p.client?.name || '-'}</td>
                  <td>{p.status}</td>
                  <td>{p.country || '-'}</td>
                  <td>{p.project_type || '-'}</td>
                  <td>{p.project_value ? `${fmtNum(p.project_value)}` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'claims':
        return (
          <table className="rpt-table">
            <thead><tr><th>{tr('Data')}</th><th>{tr('Cliente')}</th><th>{tr('Fornitore')}</th><th>{tr('Stato')}</th><th>{tr('Commenti')}</th></tr></thead>
            <tbody>
              {data.map((c: any) => (
                <tr key={c.id}>
                  <td>{formatDate(c.date)}</td>
                  <td>{c.client?.name || '-'}</td>
                  <td>{c.company?.name || '-'}</td>
                  <td>{c.status}</td>
                  <td className="rpt-truncate">{c.comments || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'orders':
        return (
          <table className="rpt-table">
            <thead><tr><th>{tr('Data')}</th><th>{tr('Fornitore')}</th><th>{tr('Cliente')}</th><th>{tr('Stato')}</th><th>{tr('Pagamento')}</th><th>{tr('Totale')}</th></tr></thead>
            <tbody>
              {data.map((o: any) => (
                <tr key={o.id}>
                  <td>{formatDate(o.order_date)}</td>
                  <td>{o.supplier_name || '-'}</td>
                  <td>{o.client_name || o.client?.name || '-'}</td>
                  <td>{o.status}</td>
                  <td>{o.payment_method || '-'}</td>
                  <td>{o.total_amount ? `${fmtNum(o.total_amount)}` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'company-visits':
        return (
          <table className="rpt-table">
            <thead><tr><th>{tr('Data')}</th><th>{tr('Fornitore')}</th><th>{tr('Oggetto')}</th><th>{tr('Stato')}</th><th>{tr('Partecipanti')}</th></tr></thead>
            <tbody>
              {data.map((v: any) => (
                <tr key={v.id}>
                  <td>{formatDate(v.date)}</td>
                  <td>{v.company?.name || '-'}</td>
                  <td className="rpt-truncate">{v.subject || '-'}</td>
                  <td>{v.status}</td>
                  <td>{v.participants_external || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'tasks':
        return (
          <table className="rpt-table">
            <thead><tr><th>{tr('Titolo')}</th><th>{tr('Stato')}</th><th>{tr('Scadenza')}</th><th>{tr('Assegnata a')}</th><th>{tr('Cliente')}</th><th>{tr('Fornitore')}</th></tr></thead>
            <tbody>
              {data.map((t: any) => (
                <tr key={t.id}>
                  <td>{t.title}</td>
                  <td>{t.status}</td>
                  <td>{t.due_date ? formatDate(t.due_date) : '-'}</td>
                  <td>{t.assigned_to_user?.name || '-'}</td>
                  <td>{t.client?.name || '-'}</td>
                  <td>{t.company?.name || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
    }
  };

  return (
    <div className="rpt-page">
      <div className="rpt-header pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{t('page.reports')}</span>
            <span className="pd-chip">PDF · Excel</span>
          </div>
          <h1 className="pd-title">{t('page.reports')}</h1>
          <p className="rpt-subtitle pd-subtitle">{tr('Esporta i dati filtrati in PDF o Excel')}</p>
        </div>
      </div>

      {error && <div className="rpt-alert rpt-alert-error">{error}</div>}
      {successMsg && (
        <div className="rpt-alert rpt-alert-ok">
          {successMsg}
        </div>
      )}

      {/* Tab bar */}
      <div className="rpt-tabs">
        {TABS.map(tab => (
          <button
            key={tab.key}
            className={`rpt-tab${activeTab === tab.key ? ' active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            {t(tab.key === 'clients' || tab.key === 'showrooms' ? 'reports.' + tab.key : 'page.' + tab.key)}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="rpt-filters">
        {renderFilters()}
        <div className="rpt-filter-group rpt-filter-actions">
          <button className="rpt-btn rpt-btn-apply" onClick={handleApplyFilters} disabled={loading}>
            {loading ? tr('Caricamento...') : tr('Applica filtri')}
          </button>
        </div>
      </div>

      {/* Summary */}
      <div className="rpt-summary">
        <span>
          {data.length !== 1 ? tr('{n} record trovati', { n: data.length }) : tr('{n} record trovato', { n: data.length })}
          {activeTab === 'visits' && data.length > 0 && (
            <span style={{ marginLeft: '0.75rem', color: selectedIds.size < data.length ? '#AF6047' : '#5f6330', fontWeight: 600 }}>
              · {selectedIds.size === 1 ? tr('{n} selezionata', { n: selectedIds.size }) : tr('{n} selezionate', { n: selectedIds.size })}
            </span>
          )}
        </span>
        <div className="rpt-export-btns">
          <button
            className="rpt-btn rpt-btn-pdf"
            onClick={() => handleExport('pdf')}
            disabled={exporting || emailExporting || data.length === 0 || (activeTab === 'visits' && selectedIds.size === 0)}
          >
            {exporting ? '...' : tr('Esporta PDF')}
          </button>
          {activeTab === 'visits' && (
            <button
              className="rpt-btn rpt-btn-share"
              onClick={handleEmailExport}
              disabled={exporting || emailExporting || selectedIds.size === 0}
              title={tr('Condividi PDF (apre il share sheet di sistema)')}
            >
              {emailExporting ? '⏳…' : '✉️ ' + tr('Condividi')}
            </button>
          )}
          {activeTab === 'visits' && (
            <button
              className="rpt-btn rpt-btn-outlook"
              onClick={handleOutlookDraftMulti}
              disabled={exporting || emailExporting || outlookExporting || selectedIds.size === 0}
              title={tr('Crea una bozza in Outlook con il PDF delle visite selezionate allegato')}
            >
              {outlookExporting ? '⏳…' : '📧 ' + tr('Bozza Outlook')}
            </button>
          )}
          <button
            className="rpt-btn rpt-btn-excel"
            onClick={() => handleExport('excel')}
            disabled={exporting || emailExporting || data.length === 0 || (activeTab === 'visits' && selectedIds.size === 0)}
          >
            {exporting ? '...' : tr('Esporta Excel')}
          </button>
        </div>
      </div>

      {/* Data table */}
      <div className="rpt-table-wrap">
        {loading ? <div className="rpt-loading">{tr('Caricamento dati...')}</div> : renderTable()}
      </div>
    </div>
  );
};

export default Reports;
