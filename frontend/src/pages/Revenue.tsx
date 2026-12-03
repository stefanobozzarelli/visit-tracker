import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import '../styles/Revenue.css';
import '../styles/Articles.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/Amministrazione.css';
import { fmtNum, itNumberFormat } from '../utils/numberFormat';
import { LifecycleBadge } from '../utils/articleLifecycle';
import { tr } from '../i18n';
import { priceTypeName, PriceTypeBadge, PriceTypeSelect } from '../utils/priceTypes';
import { ProjectPicker } from '../components/ProjectPicker';

type Tab = 'invoices' | 'statistics' | 'assistant';

interface InvoiceItem {
  id: string;
  company_id: string;
  price_type?: string | null;
  client_id?: string;
  customer_name?: string;
  suggested_client_id?: string;
  invoice_number?: string;
  invoice_date?: string;
  total_amount: number;
  currency: string;
  status: 'pending' | 'processing' | 'processed' | 'error';
  original_filename: string;
  file_size: number;
  error_message?: string;
  created_at: string;
  company?: { id: string; name: string };
  client?: { id: string; name: string; country?: string };
  uploaded_by_user?: { id: string; name: string };
  items?: LineItem[];
}

interface LineItem {
  id: string;
  line_number: number;
  article_code?: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  discount_percent?: number;
  line_total: number;
  article_id?: string | null;
  list_price?: number | null;
  match_status?: 'matched' | 'alias' | 'unmatched' | 'no_code' | null;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const canAccessRevenue = (user: any) =>
  user?.role === 'master_admin' || (user?.role === 'admin' && user?.can_view_revenue);

export const Revenue: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<Tab>('invoices');

  useEffect(() => {
    if (user && !canAccessRevenue(user)) navigate('/dashboard');
  }, [user, navigate]);

  if (!user || !canAccessRevenue(user)) return null;

  return (
    <div className="pd-page adm-rs">
      <div className="pd-hero adm-hero">
        <div className="pd-hero-main">
          <h1 className="pd-title">{tr('Fatturato')}</h1>
          <p className="pd-subtitle">{tr('Gestisci fatture, analizza il fatturato e ottieni analisi AI')}</p>
        </div>
      </div>

      <div className="adm-tabs">
        {(['invoices', 'statistics', 'assistant'] as Tab[]).map(tab => (
          <button
            key={tab}
            className={`adm-tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab === 'invoices' ? tr('Fatture') : tab === 'statistics' ? tr('Statistiche') : tr('Assistente AI')}
          </button>
        ))}
      </div>

      {activeTab === 'invoices' && <InvoicesTab />}
      {activeTab === 'statistics' && <StatisticsTab />}
      {activeTab === 'assistant' && <AssistantTab />}
    </div>
  );
};

/* ============================================================
   INVOICES TAB
   ============================================================ */
export const InvoicesTab: React.FC = () => {
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedInvoice, setExpandedInvoice] = useState<InvoiceItem | null>(null);

  // Upload state
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadCompanyId, setUploadCompanyId] = useState('');
  const [uploadClientId, setUploadClientId] = useState('');
  // Kind of price of the invoices being loaded: Standard retail unless chosen otherwise, every line can change it
  const [uploadPriceType, setUploadPriceType] = useState('retail');
  const [uploadMessages, setUploadMessages] = useState<string[]>([]);
  // Invoice entered by hand
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState({ invoice_number: '', invoice_date: new Date().toISOString().slice(0, 10), currency: 'EUR' });
  const [manualError, setManualError] = useState('');
  const [manualSaving, setManualSaving] = useState(false);

  // Filters
  const [filterCompany, setFilterCompany] = useState('');
  const [filterClient, setFilterClient] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterToVerify, setFilterToVerify] = useState(false);

  // Invoice opened from another page (e.g. a price in Prezzi clienti): /amministrazione/fatturato?invoice=<id>
  const [searchParams, setSearchParams] = useSearchParams();
  const focusId = searchParams.get('invoice');
  const [focusInvoice, setFocusInvoice] = useState<InvoiceItem | null>(null);
  const loadFocus = useCallback(async () => {
    if (!focusId) { setFocusInvoice(null); return; }
    try { const res = await apiService.getInvoice(focusId); setFocusInvoice(res.data || null); } catch { setFocusInvoice(null); }
  }, [focusId]);
  useEffect(() => { loadFocus(); }, [loadFocus]);
  const closeFocus = () => { searchParams.delete('invoice'); setSearchParams(searchParams, { replace: true }); };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, compRes, cliRes] = await Promise.all([
        apiService.getInvoices({ company_id: filterCompany || undefined, client_id: filterClient || undefined, status: filterStatus || undefined, to_verify: filterToVerify || undefined }),
        apiService.getCompanies(),
        apiService.getClients(),
      ]);
      setInvoices(invRes.data?.invoices || []);
      setCompanies(compRes.data || []);
      setClients(cliRes.data || []);
    } catch (err) {
      console.error('Errore caricamento fatture:', err);
    }
    setLoading(false);
  }, [filterCompany, filterClient, filterStatus, filterToVerify]);

  useEffect(() => { loadData(); }, [loadData]);

  // Auto-refresh processing invoices
  useEffect(() => {
    const hasProcessing = invoices.some(i => i.status === 'processing');
    if (!hasProcessing) return;
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [invoices, loadData]);

  const handleExpand = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedInvoice(null);
      return;
    }
    setExpandedId(id);
    try {
      const res = await apiService.getInvoice(id);
      setExpandedInvoice(res.data);
    } catch (err) {
      console.error('Errore caricamento dettaglio fattura:', err);
    }
  };

  const handleUpload = async (files: FileList) => {
    if (!uploadCompanyId) { alert(tr('Seleziona prima un\'azienda')); return; }
    setUploading(true);
    const messages: string[] = [];
    for (const file of Array.from(files)) {
      try {
        await apiService.uploadInvoice(file, uploadCompanyId, uploadClientId || undefined, uploadPriceType);
      } catch (err: any) {
        console.error('Errore upload:', err);
        messages.push(`${file.name}: ${err?.response?.data?.error || err?.message || tr('caricamento non riuscito')}`);
      }
    }
    setUploadMessages(messages);
    setUploading(false);
    await loadData();
  };

  const createManual = async () => {
    if (!uploadCompanyId) { setManualError(tr('Seleziona prima l\'azienda')); return; }
    if (!manual.invoice_number.trim()) { setManualError(tr('Indica il numero della fattura')); return; }
    setManualSaving(true); setManualError('');
    try {
      const r = await apiService.createManualInvoice({
        company_id: uploadCompanyId, client_id: uploadClientId || null,
        invoice_number: manual.invoice_number.trim(), invoice_date: manual.invoice_date || null, currency: manual.currency,
        price_type: uploadPriceType,
      });
      setManualOpen(false);
      setManual({ invoice_number: '', invoice_date: new Date().toISOString().slice(0, 10), currency: 'EUR' });
      await loadData();
      if (r.data?.id) {
        setExpandedId(r.data.id);
        const res = await apiService.getInvoice(r.data.id);
        setExpandedInvoice(res.data);
      }
    } catch (err: any) {
      setManualError(err?.response?.data?.error || err?.message || tr('Errore'));
    }
    setManualSaving(false);
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm(tr('Eliminare questa fattura e tutti i dati estratti?'))) return;
    try {
      await apiService.deleteInvoice(id);
      await loadData();
    } catch (err) { console.error(err); }
  };

  const handleReprocess = async (id: string) => {
    try {
      await apiService.reprocessInvoice(id);
      await loadData();
    } catch (err) { console.error(err); }
  };

  const handleDownload = async (id: string) => {
    try {
      const res = await apiService.getInvoiceDownloadUrl(id);
      if (res.data?.url) window.open(res.data.url, '_blank');
    } catch (err) { console.error(err); }
  };

  const formatCurrency = (amount: number) =>
    itNumberFormat({ style: 'currency', currency: 'EUR' }).format(amount);

  const formatDate = (date?: string) => {
    if (!date) return '–';
    return new Date(date).toLocaleDateString('it-IT');
  };

  const statusConf = (s: string) => {
    switch (s) {
      case 'processed': return { label: tr('Elaborata'), cls: 'status-processed' };
      case 'processing': return { label: tr('In elaborazione...'), cls: 'status-processing' };
      case 'error': return { label: tr('Errore'), cls: 'status-error' };
      default: return { label: tr('In attesa'), cls: 'status-pending' };
    }
  };

  return (
    <div className="revenue-tab-content adm-own">
      {/* Upload Section */}
      <div className="pd-panel" style={{ ['--pd-accent' as any]: 'var(--pantone-spice-route)' }}>
        <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Carica Fattura')}</h2></div>
        <div className="upload-controls">
          <div className="upload-selectors">
            <select value={uploadCompanyId} onChange={e => setUploadCompanyId(e.target.value)}>
              <option value="">{tr('Seleziona Azienda *')}</option>
              {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={uploadClientId} onChange={e => setUploadClientId(e.target.value)}>
              <option value="">{tr('Seleziona Cliente (opzionale)')}</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <label title={tr('Vale per tutte le righe; si può cambiare riga per riga')} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
              {tr('Tipo di prezzo')}
              <PriceTypeSelect value={uploadPriceType} onChange={setUploadPriceType} />
            </label>
          </div>
          <div
            className={`upload-zone ${isDragging ? 'dragging' : ''} ${!uploadCompanyId ? 'disabled' : ''}`}
            onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={e => { e.preventDefault(); setIsDragging(false); if (e.dataTransfer.files.length) handleUpload(e.dataTransfer.files); }}
          >
            <input
              type="file"
              accept=".pdf"
              multiple
              id="invoice-upload"
              style={{ display: 'none' }}
              onChange={e => { if (e.target.files?.length) handleUpload(e.target.files); e.target.value = ''; }}
            />
            {uploading ? (
              <p className="upload-text">{tr('Caricamento ed elaborazione in corso...')}</p>
            ) : (
              <>
                <svg className="upload-icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                <p className="upload-text">{tr('Trascina le fatture PDF qui o')} <label htmlFor="invoice-upload" className="upload-link">{tr('sfoglia')}</label></p>
                <p className="upload-hint">{tr('Solo file PDF. L\'AI estrarrà automaticamente le righe della fattura. Lo stesso file o lo stesso numero di fattura non viene caricato due volte.')}</p>
              </>
            )}
          </div>
          {uploadMessages.length > 0 && (
            <div className="invoice-error-msg" style={{ marginTop: 8 }}>
              {uploadMessages.map((m, i) => <div key={i}>{m}</div>)}
            </div>
          )}
          <div style={{ marginTop: 10 }}>
            {!manualOpen ? (
              <button className="suggestion-btn" onClick={() => { setManualOpen(true); setManualError(''); }}>{tr('+ Inserisci una fattura a mano')}</button>
            ) : (
              <div className="client-suggestion" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span>{tr('Fattura a mano per l\'azienda e il cliente scelti sopra:')}</span>
                <input placeholder={tr('Numero *')} value={manual.invoice_number} onChange={e => setManual({ ...manual, invoice_number: e.target.value })} style={{ width: 120 }} />
                <input type="date" value={manual.invoice_date} onChange={e => setManual({ ...manual, invoice_date: e.target.value })} />
                <select value={manual.currency} onChange={e => setManual({ ...manual, currency: e.target.value })}>
                  {['EUR', 'USD', 'GBP', 'CHF', 'CNY', 'KRW', 'JPY', 'AUD'].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <button className="suggestion-btn suggestion-btn-primary" disabled={manualSaving} onClick={createManual}>{manualSaving ? tr('Salvataggio…') : tr('Crea e aggiungi le righe')}</button>
                <button className="suggestion-btn" onClick={() => setManualOpen(false)}>{tr('Annulla')}</button>
                {manualError && <span className="client-suggestion-error">{manualError}</span>}
              </div>
            )}
          </div>
        </div>
      </div>

      {focusInvoice && (
        <div className="pd-panel adm-focus" style={{ ['--pd-accent' as any]: 'var(--pantone-tibetan-red)' }}>
          <div className="pd-panel-head">
            <h2 className="adm-head-title">
              <i className="adm-dot" />{tr('Fattura')} {focusInvoice.invoice_number || tr('N/D')} · {focusInvoice.company?.name || ''} · {focusInvoice.client?.name || ''} · {formatDate(focusInvoice.invoice_date)}
            </h2>
            <div style={{ display: 'flex', gap: 6 }}>
              {focusInvoice.original_filename && <button className="pd-btn pd-btn-sm" onClick={() => handleDownload(focusInvoice.id)}>{tr('Scarica PDF')}</button>}
              <button className="pd-btn pd-btn-sm" onClick={closeFocus}>{tr('Chiudi')}</button>
            </div>
          </div>
          <InvoiceDetail invoice={focusInvoice} clients={clients} onUpdate={async () => { await loadFocus(); await loadData(); }} />
        </div>
      )}

      {/* Filters */}
      <div className="adm-filterbar">
        <select value={filterCompany} onChange={e => setFilterCompany(e.target.value)}>
          <option value="">{tr('Tutte le Aziende')}</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterClient} onChange={e => setFilterClient(e.target.value)}>
          <option value="">{tr('Tutti i Clienti')}</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">{tr('Tutti gli Stati')}</option>
          <option value="processed">{tr('Elaborata')}</option>
          <option value="processing">{tr('In elaborazione')}</option>
          <option value="error">{tr('Errore')}</option>
          <option value="pending">{tr('In attesa')}</option>
        </select>
        <label>
          <input type="checkbox" checked={filterToVerify} onChange={e => setFilterToVerify(e.target.checked)} style={{ width: 'auto' }} />
          {tr('Solo prezzi da verificare')}
        </label>
      </div>

      {/* Invoice List */}
      <div className="pd-panel" style={{ ['--pd-accent' as any]: 'var(--pantone-tibetan-red)' }}>
        <div className="pd-panel-head">
          <h2 className="adm-head-title"><i className="adm-dot" />{tr('Fatture')}</h2>
          <span className="adm-count">{tr(invoices.length === 1 ? '{n} fattura' : '{n} fatture', { n: invoices.length })}</span>
        </div>

        {loading && invoices.length === 0 ? (
          <div className="adm-empty">{tr('Caricamento fatture...')}</div>
        ) : invoices.length === 0 ? (
          <div className="adm-empty">
            <p style={{ margin: 0 }}>{tr('Nessuna fattura trovata')}</p>
            <p className="empty-hint">{tr('Carica una fattura PDF per iniziare')}</p>
          </div>
        ) : (
          <div className="adm-tablewrap">
          <table className="revenue-table adm-rows">
            <thead>
              <tr>
                <th>{tr('FATTURA')}</th>
                <th>{tr('AZIENDA')}</th>
                <th>{tr('CLIENTE')}</th>
                <th>{tr('DATA')}</th>
                <th className="num">{tr('TOTALE')}</th>
                <th>{tr('STATO')}</th>
                <th>{tr('AZIONI')}</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map(inv => {
                const sc = statusConf(inv.status);
                const isExpanded = expandedId === inv.id;
                return (
                  <React.Fragment key={inv.id}>
                    <tr className={`invoice-row ${isExpanded ? 'expanded' : ''}`} onClick={() => handleExpand(inv.id)}>
                      <td>
                        <div className="invoice-cell-primary">{inv.invoice_number || tr('N/D')}</div>
                        <div className="invoice-cell-secondary">{inv.original_filename || tr('Inserita a mano')}</div>
                      </td>
                      <td>{inv.company?.name || '–'}</td>
                      <td>
                        {inv.client?.name || (inv.suggested_client_id
                          ? <span className="client-to-confirm">{tr('Da confermare')}</span>
                          : '–')}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(inv.invoice_date)}</td>
                      <td className="invoice-amount num">{formatCurrency(inv.total_amount)}</td>
                      <td><span className={`invoice-status ${sc.cls}`}>{sc.label}</span></td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="invoice-actions adm-icons">
                        {inv.original_filename && (
                        <button className="btn-icon" title={tr('Scarica PDF')} onClick={() => handleDownload(inv.id)}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        </button>
                        )}
                        {inv.original_filename && (inv.status === 'error' || inv.status === 'pending') && (
                          <button className="btn-icon" title={tr('Rielabora')} onClick={() => handleReprocess(inv.id)}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                          </button>
                        )}
                        <button className="btn-icon btn-icon-danger" title={tr('Elimina')} onClick={() => handleDelete(inv.id)}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && expandedInvoice && (
                      <tr className="invoice-detail-row adm-detail-row">
                        <td colSpan={7}>
                          <InvoiceDetail invoice={expandedInvoice} clients={clients} onUpdate={async () => {
                            const res = await apiService.getInvoice(expandedId!);
                            setExpandedInvoice(res.data);
                            await loadData();
                          }} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* Invoice Detail (expanded row) — EDITABLE */
const InvoiceDetail: React.FC<{ invoice: InvoiceItem; clients: any[]; onUpdate?: () => void }> = ({ invoice, clients, onUpdate }) => {
  const formatCurrency = (amount: number) =>
    itNumberFormat({ style: 'currency', currency: 'EUR' }).format(amount);

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editData, setEditData] = useState<any>({});
  const [addingRow, setAddingRow] = useState(false);
  const [newRow, setNewRow] = useState({ article_code: '', description: '', quantity: '', unit: 'pz', unit_price: '', price_type: '' });
  const [editingTotal, setEditingTotal] = useState(false);
  const [newTotal, setNewTotal] = useState('');
  const [saving, setSaving] = useState(false);
  const [lineError, setLineError] = useState('');

  // Projects and offers of this client with this supplier, to link a line to them
  const [refs, setRefs] = useState<{ projects: any[]; offers: any[] }>({ projects: [], offers: [] });
  useEffect(() => {
    if (!invoice.client_id) { setRefs({ projects: [], offers: [] }); return; }
    Promise.all([
      apiService.getProjects({ client_id: invoice.client_id }).catch(() => ({ data: [] })),
      apiService.getOffers({ client_id: invoice.client_id, company_id: invoice.company_id }).catch(() => ({ data: [] })),
    ]).then(([p, o]: any[]) => setRefs({
      projects: (Array.isArray(p.data) ? p.data : []).filter((x: any) => !invoice.company_id || x.supplier_id === invoice.company_id),
      offers: Array.isArray(o.data) ? o.data : [],
    }));
  }, [invoice.client_id, invoice.company_id]);
  const projectLabel = (id?: string | null) => {
    const x = refs.projects.find(p => p.id === id);
    return x ? ([x.project_code, x.project_name].filter(Boolean).join(' · ') || tr('Progetto')) : '';
  };
  const offerLabel = (id?: string | null) => {
    const x = refs.offers.find(o => o.id === id);
    return x ? tr('Offerta del {date}', { date: new Date(x.offer_date).toLocaleDateString('it-IT') }) : '';
  };

  const startEdit = (item: any) => {
    setEditingItemId(item.id);
    setEditData({
      article_code: item.article_code || '',
      description: item.description || '',
      quantity: item.quantity,
      unit: item.unit || 'pz',
      unit_price: item.unit_price,
      discount_percent: item.discount_percent || '',
      price_type: item.price_type || '',
      promo_name: item.promo_name || '',
      project_id: item.project_id || '',
      offer_id: item.offer_id || '',
      is_down_payment: !!item.is_down_payment,
    });
  };

  const saveEdit = async () => {
    if (!editingItemId) return;
    setSaving(true);
    try {
      await apiService.updateInvoiceLineItem(invoice.id, editingItemId, {
        article_code: editData.article_code,
        description: editData.description,
        quantity: Number(editData.quantity),
        unit: editData.unit,
        unit_price: Number(editData.unit_price),
        discount_percent: editData.discount_percent ? Number(editData.discount_percent) : null,
        price_type: editData.price_type || null,
        promo_name: editData.price_type === 'promozionale' ? (editData.promo_name || null) : null,
        project_id: editData.project_id || null,
        offer_id: editData.offer_id || null,
        is_down_payment: !!editData.is_down_payment,
      } as any);
      setEditingItemId(null);
      setLineError('');
      onUpdate?.();
    } catch (err: any) { console.error(err); setLineError(err?.response?.data?.error || err?.message || tr('Errore')); }
    setSaving(false);
  };

  const deleteItem = async (itemId: string) => {
    if (!window.confirm(tr('Eliminare questa riga?'))) return;
    try {
      await apiService.deleteInvoiceLineItem(invoice.id, itemId);
      onUpdate?.();
    } catch (err) { console.error(err); }
  };

  const addRow = async () => {
    if (!newRow.description) return;
    setSaving(true);
    try {
      await apiService.addInvoiceLineItem(invoice.id, {
        article_code: newRow.article_code,
        description: newRow.description,
        quantity: Number(newRow.quantity) || 0,
        unit: newRow.unit,
        unit_price: Number(newRow.unit_price) || 0,
        price_type: newRow.price_type || null,
      } as any);
      setAddingRow(false);
      setNewRow({ article_code: '', description: '', quantity: '', unit: 'pz', unit_price: '', price_type: '' });
      onUpdate?.();
    } catch (err) { console.error(err); }
    setSaving(false);
  };

  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState('');
  const suggestedClient = !invoice.client_id && invoice.suggested_client_id
    ? clients.find(c => c.id === invoice.suggested_client_id)
    : null;

  const findClient = async () => {
    setMatching(true);
    setMatchError('');
    try {
      await apiService.matchInvoiceClient(invoice.id);
      onUpdate?.();
    } catch (err) {
      console.error(err);
      setMatchError(tr('Ricerca non riuscita, riprova.'));
    }
    setMatching(false);
  };

  const saveClient = async (clientId: string) => {
    setSaving(true);
    try {
      await apiService.updateInvoiceClient(invoice.id, clientId || null);
      onUpdate?.();
    } catch (err) { console.error(err); }
    setSaving(false);
  };

  // Kind of price of the whole invoice: the lines without their own type follow it
  const savePriceType = async (priceType: string) => {
    setSaving(true);
    try {
      await apiService.updateInvoicePriceType(invoice.id, priceType || null);
      onUpdate?.();
    } catch (err) { console.error(err); }
    setSaving(false);
  };
  const invoiceTypeLabel = `${tr('Come la fattura')} (${priceTypeName(invoice.price_type || 'da_verificare')})`;

  const saveTotal = async () => {
    if (!newTotal) return;
    setSaving(true);
    try {
      await apiService.updateInvoiceTotal(invoice.id, Number(newTotal));
      setEditingTotal(false);
      onUpdate?.();
    } catch (err) { console.error(err); }
    setSaving(false);
  };

  return (
    <div className="invoice-detail">
      {invoice.error_message && (
        <div className="invoice-error-msg">
          <strong>{tr('Errore:')}</strong> {invoice.error_message}
        </div>
      )}

      <div className="invoice-detail-header">
        <div className="detail-meta">
          <span>{tr('Fattura #')}{invoice.invoice_number || tr('N/D')}</span>
          <span>{tr('Azienda:')} <strong>{invoice.company?.name || '–'}</strong></span>
          <span>
            {tr('Cliente:')}{' '}
            <select
              className="detail-client-select"
              value={invoice.client_id || ''}
              disabled={saving}
              onChange={e => saveClient(e.target.value)}
            >
              <option value="">– {tr('Nessun cliente')} –</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </span>
          {invoice.client?.country && <span>{tr('Nazione:')} <strong>{invoice.client.country}</strong></span>}
          <span title={tr('Vale per le righe senza un tipo proprio')}>
            {tr('Tipo di prezzo')}:{' '}
            <PriceTypeSelect value={invoice.price_type || ''} disabled={saving} onChange={savePriceType}
              empty={invoice.price_type ? undefined : `– ${tr('Da verificare')} –`} />
          </span>
          <span>{tr('Caricata da:')} {invoice.uploaded_by_user?.name || '–'}</span>
        </div>
        {!invoice.client_id && invoice.status === 'processed' && (
          <div className="client-suggestion">
            {suggestedClient ? (
              <>
                <span>
                  {tr('Sulla fattura:')} <strong>{invoice.customer_name || '?'}</strong> — {tr('forse è')}{' '}
                  <strong>{suggestedClient.name}</strong>
                  {suggestedClient.city ? ` (${suggestedClient.city})` : ''}?
                </span>
                <button className="suggestion-btn suggestion-btn-primary" disabled={saving} onClick={() => saveClient(suggestedClient.id)}>{tr('Conferma')}</button>
                <button className="suggestion-btn" disabled={saving} onClick={() => saveClient('')}>{tr('No')}</button>
              </>
            ) : invoice.customer_name ? (
              <>
                <span>
                  {tr('Sulla fattura:')} <strong>{invoice.customer_name}</strong> — {tr('nessun cliente simile trovato. Sceglilo dal menu o crealo tra i clienti.')}
                </span>
                <button className="suggestion-btn" disabled={matching} onClick={findClient}>{matching ? tr('Ricerca…') : tr('Cerca di nuovo')}</button>
              </>
            ) : (
              <>
                <span>{tr('Cliente non impostato.')}</span>
                <button className="suggestion-btn suggestion-btn-primary" disabled={matching} onClick={findClient}>{matching ? tr('Ricerca…') : tr('Trova cliente con AI')}</button>
              </>
            )}
            {matchError && <span className="client-suggestion-error">{matchError}</span>}
          </div>
        )}
      </div>

      {lineError && <div className="invoice-error-msg">{lineError}</div>}
      {(invoice.items && invoice.items.length > 0) || addingRow ? (
        <table className="line-items-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{tr('ARTICOLO')}</th>
              <th>{tr('DESCRIZIONE')}</th>
              <th>{tr('QTÀ')}</th>
              <th>{tr('UNITÀ')}</th>
              <th>{tr('PREZZO')}</th>
              <th>{tr('SCONTO')}</th>
              <th>{tr('TOTALE')}</th>
              <th>{tr('TIPO PREZZO')}</th>
              <th>{tr('AZIONI')}</th>
            </tr>
          </thead>
          <tbody>
            {(invoice.items || []).map((item: any) => (
              editingItemId === item.id ? (
                <tr key={item.id} className="editing-row">
                  <td>{item.line_number}</td>
                  <td><input value={editData.article_code} onChange={e => setEditData({...editData, article_code: e.target.value})} style={{width:'80px'}} /></td>
                  <td>
                    <input value={editData.description} onChange={e => setEditData({...editData, description: e.target.value})} style={{width:'100%'}} />
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.75rem', marginTop: 4 }} title={tr('Pagamento anticipato già fatto dal cliente: la riga resta sulla fattura ma non conta nel totale')}>
                      <input type="checkbox" checked={!!editData.is_down_payment} onChange={e => setEditData({ ...editData, is_down_payment: e.target.checked })} />
                      {tr('Acconto (escluso dal totale)')}
                    </label>
                  </td>
                  <td><input type="number" value={editData.quantity} onChange={e => setEditData({...editData, quantity: e.target.value})} style={{width:'70px'}} step="0.01" /></td>
                  <td><input value={editData.unit} onChange={e => setEditData({...editData, unit: e.target.value})} style={{width:'50px'}} /></td>
                  <td><input type="number" value={editData.unit_price} onChange={e => setEditData({...editData, unit_price: e.target.value})} style={{width:'80px'}} step="0.01" /></td>
                  <td><input type="number" value={editData.discount_percent} onChange={e => setEditData({...editData, discount_percent: e.target.value})} style={{width:'50px'}} step="0.1" /></td>
                  <td className="num">{formatCurrency(Number(editData.quantity) * Number(editData.unit_price))}</td>
                  <td style={{ minWidth: 170 }}>
                    <PriceTypeSelect value={editData.price_type} onChange={v => setEditData({ ...editData, price_type: v })} empty={invoiceTypeLabel} style={{ width: '100%' }} />
                    {editData.price_type === 'promozionale' && (
                      <input value={editData.promo_name} onChange={e => setEditData({ ...editData, promo_name: e.target.value })} placeholder={tr('Nome promozione')} style={{ width: '100%', marginTop: 4 }} />
                    )}
                    {refs.projects.length > 0 && (
                      <ProjectPicker
                        value={editData.project_id}
                        onChange={id => setEditData({ ...editData, project_id: id })}
                        style={{ width: '100%', marginTop: 4 }}
                        title={tr('Progetto collegato')}
                        emptyLabel={tr('Nessun progetto')}
                        options={refs.projects.map(p => ({ id: p.id, label: projectLabel(p.id) }))}
                      />
                    )}
                    {refs.offers.length > 0 && (
                      <select value={editData.offer_id} onChange={e => setEditData({ ...editData, offer_id: e.target.value })} style={{ width: '100%', marginTop: 4 }} title={tr('Offerta collegata')}>
                        <option value="">{tr('Nessuna offerta')}</option>
                        {refs.offers.map(o => <option key={o.id} value={o.id}>{offerLabel(o.id)}</option>)}
                      </select>
                    )}
                  </td>
                  <td>
                    <button className="btn-icon" onClick={saveEdit} disabled={saving} title={tr('Salva')}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>
                    </button>
                    <button className="btn-icon" onClick={() => setEditingItemId(null)} title={tr('Annulla')}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={item.id} style={item.is_down_payment ? { color: 'var(--color-text-tertiary)' } : undefined}>
                  <td>{item.line_number}</td>
                  <td className="article-code">
                    {item.article_code || '–'}
                    <LifecycleBadge article={item.article} />
                    {(item.match_status === 'matched' || item.match_status === 'alias') && (
                      <span className="li-match li-match-ok" title={tr('Articolo trovato nel listino')}>
                        {tr('a listino')} {item.list_price ? formatCurrency(item.list_price) : ''}
                        {item.list_price && Number(item.quantity) ? ` · ${tr('sconto')} ${Math.round((1 - Number(item.line_total) / Number(item.quantity) / Number(item.list_price)) * 1000) / 10}%` : ''}
                      </span>
                    )}
                    {item.match_status === 'unmatched' && (
                      <span className="li-match li-match-missing" title={tr('Il codice non è in nessun listino caricato di questa azienda: collegalo in Articoli › Codici non trovati')}>{tr('non a listino')}</span>
                    )}
                  </td>
                  <td>
                    {item.description}
                    {item.is_down_payment && (
                      <span className="li-match" style={{ marginLeft: 6 }} title={tr('Pagamento anticipato già fatto dal cliente: non conta nel totale della fattura, nel fatturato e nelle provvigioni')}>{tr('acconto · escluso dal totale')}</span>
                    )}
                  </td>
                  <td className="num">{fmtNum(item.quantity, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td>{item.unit}</td>
                  <td className="num">{formatCurrency(item.unit_price)}</td>
                  <td className="num">{item.discount_percent ? `${item.discount_percent}%` : '–'}</td>
                  <td className="num">{formatCurrency(item.line_total)}</td>
                  <td style={{ fontSize: '0.75rem' }}>
                    {/* The line's own type, or (dashed) the one of the whole invoice */}
                    <PriceTypeBadge type={item.price_type || invoice.price_type || 'da_verificare'} inherited={!item.price_type} />
                    {item.promo_name && <div>{item.promo_name}</div>}
                    {item.project_id && <div style={{ color: 'var(--color-text-tertiary)' }}>{projectLabel(item.project_id) || tr('Progetto collegato')}</div>}
                    {item.offer_id && <div style={{ color: 'var(--color-text-tertiary)' }}>{offerLabel(item.offer_id) || tr('Offerta collegata')}</div>}
                  </td>
                  <td>
                    <button className="btn-icon" onClick={() => startEdit(item)} title={tr('Modifica')}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                    <button className="btn-icon btn-icon-danger" onClick={() => deleteItem(item.id)} title={tr('Elimina')}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                  </td>
                </tr>
              )
            ))}
            {addingRow && (
              <tr className="editing-row">
                <td>+</td>
                <td><input value={newRow.article_code} onChange={e => setNewRow({...newRow, article_code: e.target.value})} placeholder={tr('Cod.')} style={{width:'80px'}} /></td>
                <td><input value={newRow.description} onChange={e => setNewRow({...newRow, description: e.target.value})} placeholder={tr('Descrizione')} style={{width:'100%'}} /></td>
                <td><input type="number" value={newRow.quantity} onChange={e => setNewRow({...newRow, quantity: e.target.value})} placeholder="0" style={{width:'70px'}} step="0.01" /></td>
                <td><input value={newRow.unit} onChange={e => setNewRow({...newRow, unit: e.target.value})} style={{width:'50px'}} /></td>
                <td><input type="number" value={newRow.unit_price} onChange={e => setNewRow({...newRow, unit_price: e.target.value})} placeholder="0" style={{width:'80px'}} step="0.01" /></td>
                <td>–</td>
                <td className="num">{formatCurrency(Number(newRow.quantity || 0) * Number(newRow.unit_price || 0))}</td>
                <td>
                  <PriceTypeSelect value={newRow.price_type} onChange={v => setNewRow({ ...newRow, price_type: v })} empty={invoiceTypeLabel} />
                </td>
                <td>
                  <button className="btn-icon" onClick={addRow} disabled={saving} title={tr('Aggiungi')}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>
                  </button>
                  <button className="btn-icon" onClick={() => setAddingRow(false)} title={tr('Annulla')}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={7} className="total-label">
                {tr('Totale')}
                {!addingRow && (
                  <button className="btn-icon" onClick={() => setAddingRow(true)} title={tr('Aggiungi riga')} style={{marginLeft:'1rem'}}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  </button>
                )}
              </td>
              <td className="num total-value" colSpan={2}>
                {editingTotal ? (
                  <div style={{display:'flex', gap:'4px', alignItems:'center'}}>
                    <input type="number" value={newTotal} onChange={e => setNewTotal(e.target.value)} style={{width:'100px'}} step="0.01" />
                    <button className="btn-icon" onClick={saveTotal} disabled={saving}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>
                    </button>
                    <button className="btn-icon" onClick={() => setEditingTotal(false)}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                  </div>
                ) : (
                  <span onClick={() => { setEditingTotal(true); setNewTotal(String(invoice.total_amount)); }} style={{cursor:'pointer'}} title={tr('Clicca per modificare il totale')}>
                    {formatCurrency(invoice.total_amount)}
                  </span>
                )}
              </td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <div>
          <p className="no-items">{tr('Nessuna riga estratta.')}</p>
          <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => setAddingRow(true)} style={{marginTop:'0.5rem'}}>{tr('+ Aggiungi Riga')}</button>
        </div>
      )}
    </div>
  );
};

/* ============================================================
   STATISTICS TAB
   ============================================================ */
const ABK_GROUP_NAMES_STATS = ['materia', 'abk stone', 'abk group', 'gardenia ariana', 'versace', 'abk', 'flaviker'];

export const StatisticsTab: React.FC = () => {
  const [stats, setStats] = useState<any>(null);
  const [companies, setCompanies] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCompany, setFilterCompany] = useState('');
  const [filterCountry, setFilterCountry] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const companiesRef = React.useRef<any[]>([]);

  const countries = useMemo(() =>
    [...new Set(clients.map((c: any) => c.country).filter(Boolean))].sort(), [clients]);

  // Load companies and clients once
  useEffect(() => {
    (async () => {
      try {
        const [compRes, cliRes] = await Promise.all([apiService.getCompanies(), apiService.getClients()]);
        const comps = compRes.data || [];
        setCompanies(comps);
        companiesRef.current = comps;
        setClients(cliRes.data || []);
      } catch (e) { console.error(e); }
    })();
  }, []);

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (filterCompany === 'gruppo_abk') {
        const normalizedAbkNames = ABK_GROUP_NAMES_STATS.map(n => n.toLowerCase().trim());
        const matched: any[] = [];
        const ids = companiesRef.current
          .filter(c => {
            const normalized = c.name.toLowerCase().trim().replace(/\s+/g, ' ');
            const isMatch = normalizedAbkNames.includes(normalized);
            if (isMatch) matched.push(c.name);
            return isMatch;
          })
          .map(c => c.id);
        console.log('Gruppo ABK filter - All companies:', companiesRef.current.map(c => c.name), '→ Matched:', matched, '→ IDs:', ids);
        if (ids.length) params.company_ids = ids.join(',');
      } else if (filterCompany) {
        params.company_id = filterCompany;
      }
      if (filterCountry) params.country = filterCountry;
      if (filterStartDate) params.start_date = filterStartDate;
      if (filterEndDate) params.end_date = filterEndDate;

      const statsRes = await apiService.getInvoiceStats(params);
      setStats(statsRes.data);
    } catch (err) { console.error(err); }
    setLoading(false);
  }, [filterCompany, filterCountry, filterStartDate, filterEndDate]);

  useEffect(() => { loadStats(); }, [loadStats]);

  const formatCurrency = (amount: number) =>
    itNumberFormat({ style: 'currency', currency: 'EUR' }).format(Number(amount) || 0);

  const formatNum = (n: number) =>
    itNumberFormat({ maximumFractionDigits: 2 }).format(Number(n) || 0);

  if (loading) return <div className="revenue-tab-content adm-own"><div className="adm-empty">{tr('Caricamento statistiche...')}</div></div>;
  if (!stats) return <div className="revenue-tab-content adm-own"><div className="adm-empty">{tr('Nessun dato disponibile')}</div></div>;

  const maxOf = (rows: any[]) => Math.max(1, ...rows.map(r => Number(r.total) || 0));
  const bar = (value: number, max: number) => (
    <span className="adm-bar"><i style={{ width: `${Math.max(2, Math.round(((Number(value) || 0) / max) * 100))}%` }} /></span>
  );
  const accent = (c: string) => ({ ['--pd-accent' as any]: c } as React.CSSProperties);

  return (
    <div className="revenue-tab-content adm-own">
      {/* Filters */}
      <div className="adm-filterbar">
        <select value={filterCompany} onChange={e => setFilterCompany(e.target.value)}>
          <option value="">{tr('Tutte le Aziende')}</option>
          <option value="gruppo_abk" style={{ fontWeight: 700 }}>── {tr('Gruppo ABK')} ──</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterCountry} onChange={e => setFilterCountry(e.target.value)}>
          <option value="">{tr('Tutti i Paesi')}</option>
          {countries.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} placeholder={tr('Data inizio')} />
        <input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} placeholder={tr('Data fine')} />
      </div>

      {/* Summary KPI */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent('var(--pantone-tibetan-red)')}>
          <span>{tr('FATTURATO TOTALE')}</span>
          <strong>{formatCurrency(stats.grand_total)}</strong>
        </div>
        <div className="pd-kpi" style={accent('var(--pantone-palm)')}>
          <span>{tr('FATTURE')}</span>
          <strong>{fmtNum(stats.invoice_count)}</strong>
        </div>
        <div className="pd-kpi" style={accent('var(--pantone-sudan-brown)')}>
          <span>{tr('TOTALE M²')}</span>
          <strong>{formatNum(stats.unit_totals?.find((u: any) => u.unit === 'm2')?.total_quantity || 0)} m²</strong>
        </div>
        <div className="pd-kpi" style={accent('var(--pantone-aqua-splash)')}>
          <span>{tr('MEDIA FATTURA')}</span>
          <strong>{stats.invoice_count > 0 ? formatCurrency(stats.grand_total / stats.invoice_count) : '–'}</strong>
        </div>
      </div>

      <div className="adm-sum-grid">
      {/* Revenue by Company */}
      {stats.revenue_by_company?.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-tibetan-red)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Fatturato per Azienda')}</h2></div>
          <div className="adm-tablewrap">
            <table className="revenue-table stats-table adm-rows">
              <thead>
                <tr><th>{tr('AZIENDA')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('FATTURATO')}</th></tr>
              </thead>
              <tbody>
                {stats.revenue_by_company.map((r: any) => (
                  <tr key={r.company_id}>
                    <td><strong>{r.company_name}</strong>{bar(r.total, maxOf(stats.revenue_by_company))}</td>
                    <td className="num">{fmtNum(r.count)}</td>
                    <td className="num">{formatCurrency(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Revenue by Country */}
      {stats.revenue_by_country?.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-spice-route)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Fatturato per Nazione')}</h2></div>
          <div className="adm-tablewrap">
            <table className="revenue-table stats-table adm-rows">
              <thead>
                <tr><th>{tr('NAZIONE')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('FATTURATO')}</th></tr>
              </thead>
              <tbody>
                {stats.revenue_by_country.map((r: any) => (
                  <tr key={r.country}>
                    <td><strong>{r.country}</strong>{bar(r.total, maxOf(stats.revenue_by_country))}</td>
                    <td className="num">{fmtNum(r.count)}</td>
                    <td className="num">{formatCurrency(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Revenue by Client */}
      {stats.revenue_by_client?.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-sudan-brown)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Fatturato per Cliente')}</h2></div>
          <div className="adm-tablewrap">
            <table className="revenue-table stats-table adm-rows">
              <thead>
                <tr><th>{tr('CLIENTE')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('FATTURATO')}</th></tr>
              </thead>
              <tbody>
                {stats.revenue_by_client.map((r: any) => (
                  <tr key={r.client_id}>
                    <td><strong>{r.client_name}</strong>{bar(r.total, maxOf(stats.revenue_by_client))}</td>
                    <td className="num">{fmtNum(r.count)}</td>
                    <td className="num">{formatCurrency(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Revenue by Month */}
      {stats.revenue_by_month?.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-aqua-splash)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Fatturato per Mese')}</h2></div>
          <div className="adm-tablewrap">
            <table className="revenue-table stats-table adm-rows">
              <thead>
                <tr><th>{tr('MESE')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('FATTURATO')}</th></tr>
              </thead>
              <tbody>
                {stats.revenue_by_month.map((r: any) => (
                  <tr key={r.month}>
                    <td>{r.month}{bar(r.total, maxOf(stats.revenue_by_month))}</td>
                    <td className="num">{fmtNum(r.count)}</td>
                    <td className="num">{formatCurrency(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </div>

      {/* Top Articles */}
      {stats.top_articles?.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-tigers-eye)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Articoli Principali')}</h2></div>
          <div className="adm-tablewrap">
            <table className="revenue-table stats-table adm-rows">
              <thead>
                <tr><th>{tr('ARTICOLO')}</th><th>{tr('DESCRIZIONE')}</th><th>{tr('UNITÀ')}</th><th className="num">{tr('QTÀ')}</th><th className="num">{tr('PREZZO MEDIO')}</th><th className="num">{tr('FATTURATO')}</th></tr>
              </thead>
              <tbody>
                {stats.top_articles.map((a: any, idx: number) => (
                  <tr key={idx}>
                    <td className="article-code">{a.article_code}</td>
                    <td>{a.description}</td>
                    <td>{a.unit}</td>
                    <td className="num">{formatNum(a.total_quantity)}</td>
                    <td className="num">{formatCurrency(a.avg_price)}</td>
                    <td className="num">{formatCurrency(a.total_revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Unit Totals */}
      {stats.unit_totals?.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-palm)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Totali per Unità')}</h2></div>
          <div className="adm-tablewrap">
            <table className="revenue-table stats-table adm-rows">
              <thead>
                <tr><th>{tr('UNITÀ')}</th><th className="num">{tr('QTÀ TOTALE')}</th><th className="num">{tr('FATTURATO TOTALE')}</th></tr>
              </thead>
              <tbody>
                {stats.unit_totals.map((u: any) => (
                  <tr key={u.unit}>
                    <td>{u.unit}</td>
                    <td className="num">{formatNum(u.total_quantity)}</td>
                    <td className="num">{formatCurrency(u.total_revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================
   AI ASSISTANT TAB
   ============================================================ */
export const AssistantTab: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const examplePrompts = [
    tr("Qual è il fatturato totale per ogni azienda?"),
    tr("Quali sono i 10 articoli più venduti in m²?"),
    tr("Confronta il fatturato di questo mese con il mese scorso"),
    tr("Quale cliente ha generato il fatturato più alto?"),
    tr("Qual è il prezzo medio delle piastrelle 60x120?"),
    tr("Quanti m² sono stati venduti in totale?"),
  ];

  const handleSend = async (question?: string) => {
    const q = question || input.trim();
    if (!q) return;

    setMessages(prev => [...prev, { role: 'user', content: q }]);
    setInput('');
    setLoading(true);

    try {
      const res = await apiService.askInvoiceQuestion(q);
      setMessages(prev => [...prev, { role: 'assistant', content: res.data?.answer || tr('Nessuna risposta.') }]);
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', content: tr('Errore nell\'elaborazione. Riprova.') }]);
    }
    setLoading(false);
  };

  return (
    <div className="revenue-tab-content assistant-tab adm-own">
      <div className="assistant-messages">
        {messages.length === 0 && (
          <div className="assistant-welcome">
            <div className="welcome-icon">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--color-info)" strokeWidth="1.5"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            </div>
            <h3>{tr('Assistente AI Fatturato')}</h3>
            <p>{tr('Fai domande sui dati delle fatture in linguaggio naturale')}</p>
            <div className="example-prompts">
              {examplePrompts.map((p, i) => (
                <button key={i} className="example-chip" onClick={() => handleSend(p)}>{p}</button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, idx) => (
          <div key={idx} className={`chat-message ${msg.role}`}>
            <div className="message-avatar">
              {msg.role === 'user' ? tr('Tu') : 'AI'}
            </div>
            <div className="message-content">
              <pre>{msg.content}</pre>
            </div>
          </div>
        ))}

        {loading && (
          <div className="chat-message assistant">
            <div className="message-avatar">AI</div>
            <div className="message-content loading-dots">{tr('Analisi in corso...')}</div>
          </div>
        )}
      </div>

      <div className="assistant-input-bar">
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.shiftKey && handleSend()}
          placeholder={tr('Fai una domanda sui dati di fatturato...')}
          disabled={loading}
        />
        <button onClick={() => handleSend()} disabled={loading || !input.trim()} className="send-btn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
        </button>
      </div>
    </div>
  );
};
