import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSessionState, useScrollRestore } from '../hooks/useSessionState';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, ClientContact, Visit, TodoItem, Company } from '../types';
import { METADATA_SECTION } from '../utils/visitMetadata';
import { downloadBlob } from '../utils/downloadBlob';
import { ClientDuplicates } from '../components/ClientDuplicates';
import '../styles/ProjectDetail.css';
import '../styles/restyle/ListRows.css';
import '../styles/Clients.css';
import { fmtNum } from '../utils/numberFormat';
import { useT, tr } from '../i18n';

// ---- Helpers ----
const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

const ROLE_CONFIG: Record<string, { label: string; className: string }> = {
  cliente:              { label: 'Cliente',           className: 'role-client' },
  developer:            { label: 'Developer',         className: 'role-developer' },
  'architetto-designer': { label: 'Architetto/Designer', className: 'role-architect' },
  other:                { label: 'Altro',             className: 'role-other' },
};

const daysSince = (d: string) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);

// ---- Component ----
export const Clients: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';

  // Data
  const [clients, setClients] = useState<Client[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  // Business card picked for a contact not saved yet (uploaded right after the contact is created)
  const [pendingBusinessCard, setPendingBusinessCard] = useState<File | null>(null);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [userAreaCompanyIds, setUserAreaCompanyIds] = useState<string[]>([]);
  const [userAreaCountries, setUserAreaCountries] = useState<string[]>([]);

  const EMPTY_CONTACT = { name: '', role: '', email: '', phone: '', wechat_id: '' };

  // Form for new client
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({ name: '', country: '', city: '', notes: '', role: 'cliente', has_showroom: false });
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);
  const [editContacts, setEditContacts] = useState<any[]>([]);
  const [showContactForm, setShowContactForm] = useState(false);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactForm, setContactForm] = useState({ name: '', role: '', email: '', phone: '', wechat_id: '' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAddingCountry, setIsAddingCountry] = useState(false);
  const [newCountryInput, setNewCountryInput] = useState('');

  // Filters — persisted across back navigation
  const [localSearch, setLocalSearch] = useSessionState('clients__search', '');
  const [countryFilter, setCountryFilter] = useSessionState('clients__country', '');
  const [roleFilter, setRoleFilter] = useSessionState('clients__role', '');
  // Admin check: clients linked to no supplier are invisible to everyone but admins
  const [supplierFilter, setSupplierFilter] = useSessionState('clients__supplier', '');

  // UI
  const [activeTab, setActiveTab] = useSessionState<'list' | 'duplicates'>('clients__tab', 'list');
  const [loading, setLoading] = useState(true);
  useScrollRestore('clients', !loading);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [openMoreId, setOpenMoreId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<Client | null>(null);
  const [deleteChecked, setDeleteChecked] = useState(false);
  const [exporting, setExporting] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  // Close menu on click outside
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (openMoreId && moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setOpenMoreId(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [openMoreId]);

  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 4000); return () => clearTimeout(t); }
  }, [success]);

  // ---- Load data ----
  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      try {
        const r = await apiService.getClients();
        if (r.success && r.data) setClients(r.data);
      } catch {}
      try {
        const r = await apiService.getVisits();
        if (r.success && r.data) setVisits(r.data);
      } catch {}
      try {
        const r = await apiService.getTodos();
        if (r.success) setTodos(Array.isArray(r.data) ? r.data : []);
      } catch {}
      try {
        const r = await apiService.getCompanies();
        if (r.success && r.data) setCompanies(r.data);
      } catch {}
      // Load user areas (for non-admin: filter companies and add countries)
      if (!isAdmin) {
        try {
          const r = await apiService.getMyAreas();
          if (r.success && r.data) {
            setUserAreaCompanyIds(r.data.companies?.map((c: any) => c.id) || []);
            setUserAreaCountries(r.data.countries || []);
          }
        } catch {}
      }
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  // ---- Lookups ----
  const getCompanyName = useCallback((id: string) => companies.find(c => c.id === id)?.name || '-', [companies]);

  // Per-client enrichment
  const clientEnrichment = useMemo(() => {
    const map = new Map<string, { lastVisit: string | null; openFollowups: number; relatedCompanies: string[] }>();

    for (const client of clients) {
      const clientVisits = visits.filter(v => v.client_id === client.id);
      const sortedVisits = clientVisits.sort((a, b) => new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime());
      const lastVisit = sortedVisits[0]?.visit_date || null;

      const openFollowups = todos.filter(t =>
        t.client_id === client.id && t.status !== 'done' && t.status !== 'completed'
      ).length;

      // Companies from visit reports
      const companyIds = new Set<string>();
      for (const v of clientVisits) {
        if (v.reports) {
          for (const r of v.reports) {
            if (r.section !== METADATA_SECTION && r.company_id) {
              companyIds.add(r.company_id);
            }
          }
        }
      }
      const relatedCompanies = [...companyIds].map(id => getCompanyName(id)).filter(n => n !== '-');

      map.set(client.id, { lastVisit, openFollowups, relatedCompanies });
    }
    return map;
  }, [clients, visits, todos, getCompanyName]);

  // ---- KPIs ----
  const kpis = useMemo(() => {
    const total = clients.length;
    const withContacts = clients.filter(c => (c.contacts?.length || 0) > 0).length;
    const cutoff60 = new Date();
    cutoff60.setDate(cutoff60.getDate() - 60);

    let notVisited = 0;
    let withOpenFollowups = 0;
    for (const c of clients) {
      const e = clientEnrichment.get(c.id);
      if (!e?.lastVisit || new Date(e.lastVisit) < cutoff60) notVisited++;
      if (e && e.openFollowups > 0) withOpenFollowups++;
    }

    return { total, withContacts, notVisited, withOpenFollowups };
  }, [clients, clientEnrichment]);

  // ---- Countries for filter and form ----
  const countries = useMemo(() => {
    const countrySet = new Set(clients.map(c => c.country).filter(Boolean));
    // Include user's area countries (so they can create clients in their assigned countries even if no clients exist yet)
    for (const c of userAreaCountries) countrySet.add(c);
    // For admin/manager: include all common countries so they can assign any country
    if (isAdmin || user?.role === 'manager') {
      ['China', 'South Korea', 'Japan', 'Taiwan', 'Hong Kong', 'Singapore', 'Thailand', 'Vietnam', 'Malaysia', 'Indonesia', 'Philippines', 'India', 'Cambodia', 'Myanmar', 'Laos', 'Australia', 'New Zealand', 'Mongolia', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Pakistan', 'UAE', 'Saudi Arabia', 'Qatar', 'Bahrain', 'Kuwait', 'Oman', 'Italy', 'USA', 'UK', 'Germany', 'France', 'Spain', 'Brazil', 'Mexico', 'Canada', 'Russia', 'Turkey'].forEach(c => countrySet.add(c));
    }
    // Also include formData.country if it's set but not in the list (for new countries being added)
    if (formData.country && !countrySet.has(formData.country)) {
      countrySet.add(formData.country);
    }
    return Array.from(countrySet).sort();
  }, [clients, userAreaCountries, formData.country, isAdmin, user?.role]);

  // ---- Companies filtered for form (non-admin sees only their area companies) ----
  const formCompanies = useMemo(() => {
    if (isAdmin) return companies;
    if (userAreaCompanyIds.length === 0) return companies; // fallback
    return companies.filter(c => userAreaCompanyIds.includes(c.id));
  }, [companies, userAreaCompanyIds, isAdmin]);

  // Only one supplier available: tick it, so a new client is never left without one
  useEffect(() => {
    if (formCompanies.length === 1 && selectedCompanyIds.length === 0) setSelectedCompanyIds([formCompanies[0].id]);
  }, [formCompanies]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Visible clients ----
  const visibleClients = useMemo(() => {
    let list = [...clients];

    if (countryFilter) list = list.filter(c => c.country === countryFilter);
    if (roleFilter) list = list.filter(c => (c as any).role === roleFilter);
    if (supplierFilter === 'none') list = list.filter(c => !((c as any).clientCompanies || []).length);

    if (localSearch.trim()) {
      const q = localSearch.toLowerCase();
      list = list.filter(c => {
        const name = c.name.toLowerCase();
        const country = (c.country || '').toLowerCase();
        const contactNames = (c.contacts || []).map(ct => ct.name.toLowerCase()).join(' ');
        return name.includes(q) || country.includes(q) || contactNames.includes(q);
      });
    }

    // Sort by role then name
    const roleOrder: Record<string, number> = { cliente: 0, developer: 1, 'architetto-designer': 2, other: 3 };
    list.sort((a, b) => {
      const ra = roleOrder[(a as any).role || 'cliente'] ?? 99;
      const rb = roleOrder[(b as any).role || 'cliente'] ?? 99;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [clients, countryFilter, roleFilter, supplierFilter, localSearch]);

  // ---- Form handlers ----
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCompanyIds.length === 0) {
      setError(tr('Scegli almeno un fornitore per il cliente'));
      return;
    }
    try {
      const res = await apiService.createClient(formData.name, formData.country, formData.notes, formData.role, selectedCompanyIds, formData.city, formData.has_showroom);
      if (res.success && res.data) {
        // Add new client immediately to local state — no reload needed
        setClients(prev => [...prev, res.data].sort((a: Client, b: Client) => a.name.localeCompare(b.name)));
      }
      setSuccess(tr('Cliente creato'));
      resetForm();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleEdit = (client: Client) => {
    setOpenMoreId(null);
    navigate(`/contacts/${client.id}/edit`);
  };

  const handleDelete = (client: Client) => {
    setOpenMoreId(null);
    setDeleteConfirm(client);
    setDeleteChecked(false);
  };

  const confirmDelete = async () => {
    if (!deleteConfirm || !deleteChecked) return;
    try {
      await apiService.deleteClient(deleteConfirm.id);
      setSuccess(tr('Cliente eliminato'));
      setDeleteConfirm(null);
      loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const resetForm = () => {
    setFormData({ name: '', country: '', city: '', notes: '', role: 'cliente', has_showroom: false });
    setSelectedCompanyIds([]);
    setEditContacts([]);
    setShowContactForm(false);
    setEditingContactId(null);
    setContactForm(EMPTY_CONTACT);
    setEditingId(null);
    setShowForm(false);
  };

  // Contact handlers (edit mode only)
  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId || !contactForm.name.trim()) return;
    try {
      if (editingContactId) {
        await apiService.updateClientContact(editingContactId, contactForm);
        setSuccess(tr('Contatto aggiornato'));
      } else {
        await apiService.addClientContact(editingId, contactForm);
        setSuccess(tr('Contatto aggiunto'));
      }
      // If new contact and has pending business card, upload it
      if (!editingContactId && pendingBusinessCard) {
        // Reload to get the new contact ID
        const reloadRes = await apiService.getClient(editingId);
        if (reloadRes.success && reloadRes.data) {
          const newContacts = reloadRes.data.contacts || [];
          const newContact = newContacts.find((c: any) => c.name === contactForm.name.trim());
          if (newContact) {
            await apiService.uploadBusinessCard(editingId, newContact.id, pendingBusinessCard);
          }
        }
      }
      setContactForm(EMPTY_CONTACT);
      setPendingBusinessCard(null);
      setEditingContactId(null);
      setShowContactForm(false);
      const r = await apiService.getClient(editingId);
      if (r.success && r.data) setEditContacts(r.data.contacts || []);
      loadData();
    } catch (err) { setError((err as Error).message); }
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!window.confirm(tr('Eliminare questo contatto?'))) return;
    try {
      await apiService.deleteClientContact(contactId);
      setEditContacts(prev => prev.filter(c => c.id !== contactId));
      setSuccess(tr('Contatto eliminato'));
      loadData();
    } catch (err) { setError((err as Error).message); }
  };

  const handleBusinessCardUpload = async (contactId: string, file: File) => {
    if (!editingId) return;
    try {
      await apiService.uploadBusinessCard(editingId, contactId, file);
      const r = await apiService.getClient(editingId);
      if (r.success && r.data) setEditContacts(r.data.contacts || []);
      setSuccess(tr('Biglietto da visita caricato'));
    } catch { setError(tr('Errore nel caricamento del biglietto da visita')); }
  };

  // ---- Export ----
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters = { country: countryFilter, role: roleFilter };
      const blob = format === 'pdf'
        ? await apiService.exportClientsPdf(filters)
        : await apiService.exportClientsExcel(filters);
      downloadBlob(blob, `clients-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="clients-page lr-page"><div className="lr-loading">{tr('Caricamento clienti...')}</div></div>;
  }

  return (
    <div className="clients-page lr-page">
      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-soft">{visibleClients.length !== 1 ? tr('{n} clienti', { n: visibleClients.length }) : tr('{n} cliente', { n: 1 })}</span>
          </div>
          <h1 className="pd-title">{t('page.clients')}</h1>
          <p className="pd-subtitle">{tr('Gestisci il portafoglio clienti e i contatti')}</p>
        </div>
        <div className="lr-hero-actions">
          <button className="pd-btn pd-btn-sm lr-btn-pdf" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm lr-btn-xls" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-primary" onClick={() => { resetForm(); setShowForm(true); }}>
            {tr('+ Aggiungi cliente')}
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="clients-alert clients-alert-error">{error}</div>}
      {success && <div className="clients-alert clients-alert-success">{success}</div>}

      {/* Tab switcher (admin only) */}
      {isAdmin && (
        <div className="lr-tabs">
          {(['list', 'duplicates'] as const).map(tab => (
            <button
              key={tab}
              className={`lr-tab${activeTab === tab ? ' active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === 'list' ? tr('📋 Lista') : tr('🔍 Duplicati')}
            </button>
          ))}
        </div>
      )}

      {/* Duplicates panel */}
      {activeTab === 'duplicates' && isAdmin && (
        <div className="pd-card clients-form-card" style={{ '--pd-accent': 'var(--pantone-sudan-brown)' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>⧉</span>{tr('Ricerca duplicati')}</h3>
          <p className="clients-form-hint">
            {tr('Confronta tutti i clienti per nome e unisci i doppioni in un click.')}
          </p>
          <ClientDuplicates allClients={clients} />
        </div>
      )}

      {/* Form */}
      {showForm && (
        <div className="pd-card clients-form-card" style={{ '--pd-accent': 'var(--pantone-tibetan-red)' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>+</span>{tr('Aggiungi nuovo cliente')}</h3>
          <form onSubmit={handleSubmit}>
            <div className="clients-form-row">
              <div className="clients-form-group">
                <label>{tr('Nome cliente *')}</label>
                <input type="text" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} required />
              </div>
              <div className="clients-form-group">
                <label>{tr('Paese *')}</label>
                {isAddingCountry ? (
                  <div className="clients-country-add">
                    <input
                      type="text"
                      value={newCountryInput}
                      onChange={e => setNewCountryInput(e.target.value)}
                      placeholder={tr('Nome del nuovo paese...')}
                      autoFocus
                    />
                    <button type="button" className="clients-country-btn" onClick={() => {
                      if (newCountryInput.trim()) {
                        setFormData({ ...formData, country: newCountryInput.trim() });
                        setIsAddingCountry(false);
                        setNewCountryInput('');
                      }
                    }}>OK</button>
                    <button type="button" className="clients-country-btn cancel" onClick={() => { setIsAddingCountry(false); setNewCountryInput(''); }}>X</button>
                  </div>
                ) : (
                  <select
                    value={formData.country}
                    onChange={e => {
                      if (e.target.value === '__add_new__') {
                        setIsAddingCountry(true);
                      } else {
                        setFormData({ ...formData, country: e.target.value });
                      }
                    }}
                    required
                  >
                    <option value="">{tr('Seleziona paese...')}</option>
                    {countries.map(c => <option key={c} value={c}>{c}</option>)}
                    <option value="__add_new__">{tr('+ Aggiungi nuovo paese...')}</option>
                  </select>
                )}
              </div>
              <div className="clients-form-group">
                <label>{tr('Città')}</label>
                <input type="text" value={formData.city} onChange={e => setFormData({ ...formData, city: e.target.value })} placeholder={tr('Città...')} />
              </div>
              <div className="clients-form-group">
                <label>{tr('Tipo')}</label>
                <select value={formData.role} onChange={e => setFormData({ ...formData, role: e.target.value })}>
                  <option value="cliente">{tr('Cliente')}</option>
                  <option value="developer">{tr('Developer')}</option>
                  <option value="architetto-designer">{tr('Architetto/Designer')}</option>
                  <option value="other">{tr('Altro')}</option>
                </select>
              </div>
            </div>
            <div className="clients-form-group">
              <label>{tr('Note')}</label>
              <textarea value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} rows={2} />
            </div>
            {/* Showroom toggle */}
            <div className="clients-form-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.has_showroom}
                  onChange={e => setFormData({ ...formData, has_showroom: e.target.checked })}
                  style={{ width: '18px', height: '18px', accentColor: '#6F303A' }}
                />
                <span>{tr('Ha uno showroom')}</span>
              </label>
            </div>
            {/* Suppliers checkboxes */}
            <div className="clients-form-group">
              <label>{tr('Fornitori')}</label>
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                gap: '0.5rem',
                marginTop: '0.5rem',
                padding: '0.75rem',
                background: 'var(--color-bg-primary)',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
              }}>
                {formCompanies.map(company => {
                  const isSelected = selectedCompanyIds.includes(company.id);
                  return (
                    <label key={company.id} style={{
                      display: 'flex', alignItems: 'center', gap: '0.5rem',
                      padding: '0.5rem 0.75rem', borderRadius: '8px', fontSize: '0.875rem',
                      fontWeight: isSelected ? 600 : 400,
                      border: isSelected ? '1.5px solid rgba(111, 48, 58, 0.4)' : '1.5px solid transparent',
                      background: isSelected ? 'rgba(111, 48, 58, 0.08)' : 'var(--color-white)',
                      color: isSelected ? 'var(--color-info)' : 'var(--color-text-secondary)',
                      cursor: 'pointer', userSelect: 'none', transition: 'all 0.15s ease',
                      boxShadow: isSelected ? '0 1px 3px rgba(111, 48, 58, 0.1)' : 'none',
                    }}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={e => {
                          if (e.target.checked) {
                            setSelectedCompanyIds(prev => [...prev, company.id]);
                          } else {
                            setSelectedCompanyIds(prev => prev.filter(id => id !== company.id));
                          }
                        }}
                        style={{ margin: 0, width: '16px', height: '16px', accentColor: '#6F303A', flexShrink: 0 }}
                      />
                      {company.name}
                    </label>
                  );
                })}
              </div>
              {selectedCompanyIds.length > 0 && (
                <div style={{ marginTop: '0.375rem', fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                  {formCompanies.filter(c => selectedCompanyIds.includes(c.id)).length !== 1 ? tr('{n} fornitori selezionati', { n: formCompanies.filter(c => selectedCompanyIds.includes(c.id)).length }) : tr('{n} fornitore selezionato', { n: 1 })}
                </div>
              )}
            </div>
            <div className="clients-form-actions">
              <button type="submit" className="pd-btn pd-btn-primary">{tr('Crea cliente')}</button>
              <button type="button" className="pd-btn" onClick={resetForm}>{tr('Annulla')}</button>
            </div>
          </form>
        </div>
      )}

      {/* KPI row + list (hidden when duplicates tab active) */}
      {activeTab === 'list' && <><div className="pd-kpis">
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-tibetan-red)' } as React.CSSProperties}>
          <span>{tr('Clienti totali')}</span>
          <strong>{fmtNum(kpis.total)}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-palm)' } as React.CSSProperties}>
          <span>{tr('Con contatti')}</span>
          <strong>{kpis.withContacts}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-sudan-brown)' } as React.CSSProperties}>
          <span>{tr('Non visitati (60 gg)')}</span>
          <strong className={kpis.notVisited > 0 ? 'lr-alert' : undefined}>{kpis.notVisited}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': 'var(--pantone-aqua-splash)' } as React.CSSProperties}>
          <span>{tr('Follow-up aperti')}</span>
          <strong className={kpis.withOpenFollowups > 0 ? 'lr-alert' : undefined}>{kpis.withOpenFollowups}</strong>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="lr-filters">
        <div className="lr-filters-row">
          <input
            type="text"
            placeholder={tr('Cerca clienti...')}
            value={localSearch}
            onChange={e => setLocalSearch(e.target.value)}
          />
          <select
            className={countryFilter ? 'active' : undefined}
            value={countryFilter}
            onChange={e => setCountryFilter(e.target.value)}
          >
            <option value="">{tr('Tutti i paesi')}</option>
            {countries.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            className={roleFilter ? 'active' : undefined}
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value)}
          >
            <option value="">{tr('Tutti i tipi')}</option>
            <option value="cliente">{tr('Cliente')}</option>
            <option value="developer">{tr('Developer')}</option>
            <option value="architetto-designer">{tr('Architetto/Designer')}</option>
            <option value="other">{tr('Altro')}</option>
          </select>
          {isAdmin && (
            <select
              className={supplierFilter ? 'active' : undefined}
              value={supplierFilter}
              onChange={e => setSupplierFilter(e.target.value)}
              title={tr('I clienti senza fornitore li vedono solo gli amministratori')}
            >
              <option value="">{tr('Con e senza fornitore')}</option>
              <option value="none">{tr('Senza fornitore')}</option>
            </select>
          )}
        </div>
      </div>

      {/* List: one box per client */}
      {visibleClients.length === 0 ? (
        <div className="lr-empty">
          <div className="lr-empty-icon">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
          </div>
          <div className="lr-empty-text">{tr('Nessun cliente trovato')}</div>
          <div className="lr-empty-hint">{tr('Prova a modificare i filtri o aggiungi un nuovo cliente')}</div>
        </div>
      ) : (
        <div className="lr-list">
          {visibleClients.map(client => {
            const role = (client as any).role || 'cliente';
            const roleConf = ROLE_CONFIG[role] || ROLE_CONFIG.cliente;
            const enrichment = clientEnrichment.get(client.id);
            const contactCount = client.contacts?.length || 0;
            const allCc = (client as any).clientCompanies || [];
            const suppliers = (isAdmin ? allCc : allCc.filter((cc: any) => userAreaCompanyIds.includes(cc.company_id)))
              .map((cc: any) => cc.company?.name || getCompanyName(cc.company_id));
            const place = [client.city, client.country].filter(Boolean).join(', ');

            return (
              <div key={client.id} className="lr-card" onDoubleClick={() => navigate(`/clients/${client.id}`)}>
                <div className="lr-main">
                  <div className="lr-top">
                    <span className={`client-role-badge ${roleConf.className}`}>{tr(roleConf.label)}</span>
                  </div>
                  <div className="lr-title">{client.name}</div>
                  {place && <div className="lr-sub">{place}</div>}
                  {client.notes && <div className="lr-sub lr-clamp">{client.notes}</div>}
                </div>

                <dl className="lr-facts">
                  <div>
                    <dt>{tr('Fornitori')}</dt>
                    <dd>{suppliers.length > 0 ? <span className="client-companies">{suppliers.join(', ')}</span> : <span className="lr-muted">-</span>}</dd>
                  </div>
                  <div>
                    <dt>{tr('Ultimo incontro')}</dt>
                    <dd>
                      {enrichment?.lastVisit ? (
                        <span className={`client-last-visit${daysSince(enrichment.lastVisit) > 60 ? ' overdue' : ''}`}>
                          {formatDate(enrichment.lastVisit)}
                        </span>
                      ) : (
                        <span className="lr-muted">{tr('Mai')}</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{tr('Follow-up')}</dt>
                    <dd>
                      {enrichment && enrichment.openFollowups > 0 ? (
                        <span className="client-followup-badge clickable" onClick={e => { e.stopPropagation(); navigate('/tasks'); }}>{tr('{n} aperti', { n: enrichment.openFollowups })}</span>
                      ) : (
                        <span className="lr-muted">-</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{tr('Contatti')}</dt>
                    <dd>
                      <span className={`client-contacts-badge${contactCount > 0 ? ' has' : ''}`}>
                        {contactCount !== 1 ? tr('{n} contatti', { n: contactCount }) : tr('{n} contatto', { n: 1 })}
                      </span>
                    </dd>
                  </div>
                </dl>

                <div className="lr-side" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                  <div className="lr-actions">
                    <button className="lr-btn primary" onClick={() => navigate(`/clients/${client.id}`)}>
                      {tr('Visualizza')}
                    </button>
                    <button className="lr-btn" onClick={() => handleEdit(client)}>
                      {tr('Modifica')}
                    </button>
                    {isAdmin && (
                      <button className="lr-btn danger" onClick={() => handleDelete(client)}>
                        {tr('Elimina')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      </>}

      {/* Delete modal */}
      {deleteConfirm && (
        <div className="clients-modal-overlay" onClick={() => setDeleteConfirm(null)}>
          <div className="clients-modal" onClick={e => e.stopPropagation()}>
            <h2>{tr('Elimina cliente')}</h2>
            <p>{tr('Verranno eliminati')} <strong>{deleteConfirm.name}</strong> {tr('e tutti gli incontri associati. L\'operazione è irreversibile.')}</p>
            <label className="clients-modal-check">
              <input type="checkbox" checked={deleteChecked} onChange={e => setDeleteChecked(e.target.checked)} />
              {tr('Confermo di voler eliminare questo cliente')}
            </label>
            <div className="clients-modal-actions">
              <button className="clients-btn-cancel" onClick={() => setDeleteConfirm(null)}>{tr('Annulla')}</button>
              <button className="clients-btn-danger" onClick={confirmDelete} disabled={!deleteChecked}>{tr('Elimina cliente')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
