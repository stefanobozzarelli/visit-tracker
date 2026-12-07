import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Company, Client } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/ProjectForm.css';
import '../styles/restyle/FormPages.css';
import { tr } from '../i18n';
import { SupplierPicker } from '../components/SupplierPicker';

const PROJECT_STATUSES = ['ATTIVO', 'COMPLETATO', 'SOSPESO', 'CANCELLATO'];
const PROJECT_DEVELOPMENT = [
  'INFO DAL CLIENTE', 'RICHIESTA OFFERTA', 'OFFERTA FATTA',
  'ORDINE CONFERMATO', 'IN PRODUZIONE', 'SPEDITO PARZIALMENTE',
  'SPEDITO', 'CONSEGNATO',
];
const PROJECT_REGISTRATION = [
  'INFO DAL CLIENTE', 'RICHIESTA REGISTRAZIONE',
  'PROGETTO REGISTRATO', 'REGISTRAZIONE RIFIUTATA',
];
const PROJECT_TYPES = ['RESIDENTIAL', 'COMMERCIAL'];
const DETAIL_TYPES = ['HOTEL', 'BUILDING', 'VILLA', 'APARTMENT', 'OFFICE', 'RETAIL', 'RESTAURANT', 'SPA'];

interface FormData {
  supplier_id: string;
  client_id: string;
  country: string;
  registration_date: string;
  project_name: string;
  status: string;
  project_development: string;
  project_registration: string;
  company_registration_code: string;
  project_address: string;
  project_type: string;
  detail_of_project_type: string;
  designated_area: string;
  architect_designer: string;
  architect_client_ids: string[];
  developer: string;
  developer_client_id: string;
  contractor: string;
  item: string;
  quantity: string;
  provisional_items: { item: string; quantity: string }[];
  note: string;
  estimated_order_date: string;
  estimated_delivery_date: string;
  estimated_arrival_date: string;
  estimated_order_note: string;
  estimated_delivery_note: string;
  estimated_arrival_note: string;
  project_value: string;
  project_value_manual: boolean;
  total_value_shipped: string;
}

const emptyForm: FormData = {
  supplier_id: '', client_id: '', country: '', registration_date: '',
  project_name: '', status: 'ATTIVO', project_development: '', project_registration: '', company_registration_code: '',
  project_address: '', project_type: '', detail_of_project_type: '', designated_area: '',
  architect_designer: '', architect_client_ids: [], developer: '', developer_client_id: '', contractor: '', item: '', quantity: '', provisional_items: [{ item: '', quantity: '' }],
  note: '', estimated_order_date: '', estimated_delivery_date: '',
  estimated_arrival_date: '', estimated_order_note: '', estimated_delivery_note: '', estimated_arrival_note: '',
  project_value: '', project_value_manual: false, total_value_shipped: '',
};

const toDateInput = (d?: string) => {
  if (!d) return '';
  try { return new Date(d).toISOString().split('T')[0]; } catch { return ''; }
};

// Month/year fields are stored as a date on the 1st of the month; the form keeps "YYYY-MM"
// (either part may be empty while the user is still choosing). Year only is "YYYY-",
// saved as 1 January with the "year only" flag.
const toMonthInput = (d?: string, yearOnly?: boolean) => {
  if (!d) return '';
  const m = String(d).match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  return yearOnly ? `${m[1]}-` : `${m[1]}-${m[2]}`;
};

// Pantone accents (same as the project detail page)
const P = '#6F303A';      // Tibetan Red
const SPICE = '#AF6047';  // Spice Route
const TIGER = '#937D64';  // Tiger's Eye
const PALM = '#B0AF6A';   // Palm
const SUDAN = '#A46F37';  // Sudan Brown
const TEAL = '#2F6E72';   // Aqua Splash, dark
const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];

const MonthYearInput: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const [year = '', month = ''] = (value || '').split('-');
  const current = new Date().getFullYear();
  const years: number[] = [];
  for (let y = current - 3; y <= current + 10; y++) years.push(y);
  if (year && !years.includes(Number(year))) years.unshift(Number(year));
  const update = (y: string, m: string) => onChange(y || m ? `${y}-${m}` : '');
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
      <select value={month} onChange={e => update(year, e.target.value)}>
        <option value="">{tr('Mese')}</option>
        {MONTHS.map((label, i) => {
          const v = String(i + 1).padStart(2, '0');
          return <option key={v} value={v}>{tr(label)}</option>;
        })}
      </select>
      <select value={year} onChange={e => update(e.target.value, month)}>
        <option value="">{tr('Anno')}</option>
        {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
      </select>
    </div>
  );
};

export const ProjectForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isEdit = !!id;

  const [form, setForm] = useState<FormData>(emptyForm);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [allProjects, setAllProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [isAddingCountry, setIsAddingCountry] = useState(false);
  const [newCountryInput, setNewCountryInput] = useState('');
  const [isDeletingCountry, setIsDeletingCountry] = useState(false);
  const [countryToDelete, setCountryToDelete] = useState<string | null>(null);
  const [quickAddTarget, setQuickAddTarget] = useState<'developer' | 'architect' | null>(null);
  const [quickAddForm, setQuickAddForm] = useState({ name: '', country: '', addToAnagrafica: true });
  const [quickAddCompanyIds, setQuickAddCompanyIds] = useState<string[]>([]);
  const [quickAddSaving, setQuickAddSaving] = useState(false);
  const [quickAddError, setQuickAddError] = useState('');
  const [linkedClientIds, setLinkedClientIds] = useState<string[]>([]);
  // Company project code (e.g. ABS-26-300): generated by the server, editable only after confirming
  const [projectCode, setProjectCode] = useState('');
  const [codeDraft, setCodeDraft] = useState('');
  const [codeUnlocked, setCodeUnlocked] = useState(false);
  const [projectNumber, setProjectNumber] = useState('');

  const unlockProjectCode = () => {
    if (window.confirm(tr('Il codice progetto viene generato automaticamente. Vuoi davvero modificarlo?'))) {
      setCodeUnlocked(true);
    }
  };

  useEffect(() => { loadData(); }, [id]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [compRes, cliRes, projRes] = await Promise.all([
        apiService.getCompanies(),
        apiService.getClients(),
        apiService.getProjects(),
      ]);
      if (compRes.success && compRes.data) setCompanies(compRes.data);
      if (cliRes.success && cliRes.data) setClients(cliRes.data);
      if (projRes.success && projRes.data) setAllProjects(projRes.data);

      // Pre-fill client from URL param (e.g. from client detail page)
      if (!isEdit) {
        const urlClientId = searchParams.get('clientId');
        if (urlClientId) setForm(prev => ({ ...prev, client_id: urlClientId }));
      }

      if (isEdit) {
        const projRes = await apiService.getProject(id!);
        if (projRes.success && projRes.data) {
          const p = projRes.data;
          setForm({
            supplier_id: p.supplier_id || '',
            client_id: p.client_id || '',
            country: p.country || '',
            registration_date: toDateInput(p.registration_date),
            project_name: p.project_name || '',
            status: p.status || 'ATTIVO',
            project_development: p.project_development || '',
            project_registration: p.project_registration || '',
            company_registration_code: p.company_registration_code || '',
            project_address: p.project_address || '',
            project_type: p.project_type || '',
            detail_of_project_type: p.detail_of_project_type || '',
            designated_area: p.designated_area || '',
            architect_designer: p.architect_designer || '',
            architect_client_ids: Array.isArray(p.architect_clients) ? p.architect_clients.map((c: any) => c.id) : [],
            developer: p.developer || '',
            developer_client_id: p.developer_client_id || '',
            contractor: p.contractor || '',
            item: p.item || '',
            quantity: p.quantity || '',
            provisional_items: Array.isArray(p.provisional_items) && p.provisional_items.length
              ? p.provisional_items.map((r: any) => ({ item: r.item || '', quantity: r.quantity || '' }))
              : [{ item: p.item || '', quantity: p.quantity || '' }],
            note: p.note || '',
            estimated_order_date: toMonthInput(p.estimated_order_date, p.estimated_order_year_only),
            estimated_order_note: p.estimated_order_note || '',
            estimated_delivery_date: toMonthInput(p.estimated_delivery_date, p.estimated_delivery_year_only),
            estimated_delivery_note: p.estimated_delivery_note || '',
            estimated_arrival_date: toMonthInput(p.estimated_arrival_date, p.estimated_arrival_year_only),
            estimated_arrival_note: p.estimated_arrival_note || '',
            project_value: p.project_value != null ? String(p.project_value) : '',
            project_value_manual: !!p.project_value_manual,
            total_value_shipped: p.total_value_shipped != null ? String(p.total_value_shipped) : '',
          });
          setProjectCode(p.project_code || '');
          setCodeDraft(p.project_code || '');
          setCodeUnlocked(false);
          setProjectNumber(p.project_number != null ? String(p.project_number) : '');
        }
      }
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };

  const selectedClient = useMemo(() => clients.find(c => c.id === form.client_id), [clients, form.client_id]);
  useEffect(() => {
    if (selectedClient && !form.country) {
      setForm(prev => ({ ...prev, country: selectedClient.country || '' }));
    }
  }, [selectedClient]);

  useEffect(() => {
    if (!form.client_id) { setLinkedClientIds([]); return; }
    apiService.getClientReferrals(form.client_id).then(res => {
      if (res.success && res.data) {
        const ids = (res.data as any[]).flatMap(r => [r.from_client_id, r.to_client_id]).filter(cid => cid !== form.client_id);
        setLinkedClientIds([...new Set(ids)]);
      }
    }).catch(() => {});
  }, [form.client_id]);

  const architectOptions = useMemo(() => {
    const all = clients.filter(c => (c as Client & { role?: string }).role === 'architetto-designer').sort((a, b) => a.name.localeCompare(b.name));
    const linked = all.filter(c => linkedClientIds.includes(c.id));
    const others = all.filter(c => !linkedClientIds.includes(c.id));
    return { linked, others };
  }, [clients, linkedClientIds]);

  const developerOptions = useMemo(() => {
    const all = clients.filter(c => (c as Client & { role?: string }).role === 'developer').sort((a, b) => a.name.localeCompare(b.name));
    const linked = all.filter(c => linkedClientIds.includes(c.id));
    const others = all.filter(c => !linkedClientIds.includes(c.id));
    return { linked, others };
  }, [clients, linkedClientIds]);

  // Derive unique countries from clients + existing projects
  const existingCountries = useMemo(() => {
    const fromClients = clients.map(c => c.country).filter(Boolean);
    const fromProjects = allProjects.map((p: any) => p.country).filter(Boolean);
    return [...new Set([...fromClients, ...fromProjects])].sort();
  }, [clients, allProjects]);

  const handleChange = (field: keyof FormData, value: string) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const addArchitectClient = (clientId: string) => {
    if (!clientId || form.architect_client_ids.includes(clientId)) return;
    setForm(prev => ({ ...prev, architect_client_ids: [...prev.architect_client_ids, clientId] }));
  };

  const removeArchitectClient = (clientId: string) => {
    setForm(prev => ({ ...prev, architect_client_ids: prev.architect_client_ids.filter(id => id !== clientId) }));
  };

  const handleQuickAdd = async () => {
    if (!quickAddForm.name.trim()) { setQuickAddError(tr('Nome obbligatorio')); return; }
    if (quickAddForm.addToAnagrafica && !quickAddForm.country.trim()) { setQuickAddError(tr('Paese obbligatorio')); return; }
    if (quickAddForm.addToAnagrafica && quickAddCompanyIds.length === 0) { setQuickAddError(tr('Scegli almeno un fornitore per il cliente')); return; }
    setQuickAddSaving(true);
    setQuickAddError('');
    try {
      if (quickAddForm.addToAnagrafica) {
        const role = quickAddTarget === 'developer' ? 'developer' : 'architetto-designer';
        const res = await apiService.createClient(quickAddForm.name.trim(), quickAddForm.country.trim(), undefined, role, quickAddCompanyIds);
        if (res.success && res.data) {
          const newClient = res.data;
          setClients(prev => [...prev, newClient].sort((a, b) => a.name.localeCompare(b.name)));
          if (quickAddTarget === 'developer') {
            setForm(prev => ({ ...prev, developer_client_id: newClient.id, developer: prev.developer || newClient.name }));
          } else {
            setForm(prev => ({ ...prev, architect_client_ids: [...prev.architect_client_ids, newClient.id] }));
          }
        } else {
          setQuickAddError(res.error || tr('Errore')); return;
        }
      } else {
        // Solo testo, nessun record in anagrafica
        if (quickAddTarget === 'developer') {
          setForm(prev => ({ ...prev, developer: quickAddForm.name.trim() }));
        } else {
          setForm(prev => ({ ...prev, architect_designer: prev.architect_designer ? `${prev.architect_designer}, ${quickAddForm.name.trim()}` : quickAddForm.name.trim() }));
        }
      }
      setQuickAddTarget(null);
      setQuickAddForm({ name: '', country: '', addToAnagrafica: true });
      setQuickAddCompanyIds([]);
    } catch {
      setQuickAddError(tr('Errore di rete'));
    } finally {
      setQuickAddSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.project_name) { setError(tr('Il nome del progetto è obbligatorio')); return; }
    const partialMonth = [form.estimated_order_date, form.estimated_delivery_date, form.estimated_arrival_date]
      .some(v => v && !/^\d{4}-(\d{2})?$/.test(v));
    if (partialMonth) { setError(tr('Tempistiche: seleziona l\'anno (il mese è facoltativo)')); return; }

    try {
      setSaving(true);
      setError('');
      const payload: any = { ...form };
      delete payload.item; delete payload.quantity; // the backend fills them from provisional_items
      payload.project_value_manual = !!form.project_value_manual;
      if (form.project_value_manual) {
        // Manual override: persist the entered value
        payload.project_value = payload.project_value ? parseFloat(payload.project_value) : null;
      } else {
        // Auto mode: backend recomputes from linked offers; don't overwrite with stale value
        delete payload.project_value;
      }
      if (payload.total_value_shipped) payload.total_value_shipped = parseFloat(payload.total_value_shipped);
      else payload.total_value_shipped = null;
      if (!payload.supplier_id) payload.supplier_id = null;
      if (!payload.client_id) payload.client_id = null;
      if (!payload.developer_client_id) payload.developer_client_id = null;
      if (!payload.registration_date) payload.registration_date = null;
      for (const k of ['estimated_order_date', 'estimated_delivery_date', 'estimated_arrival_date']) {
        const v = payload[k] || '';
        const yearOnly = /^\d{4}-$/.test(v);
        payload[k] = /^\d{4}-\d{2}$/.test(v) ? `${v}-01` : yearOnly ? `${v}01-01` : null;
        payload[k.replace('_date', '_year_only')] = yearOnly;
      }
      for (const k of ['estimated_order_note', 'estimated_delivery_note', 'estimated_arrival_note']) {
        payload[k] = (payload[k] || '').trim() || null;
      }
      payload.company_registration_code = form.company_registration_code.trim() || null;

      // Changed project code: second confirmation before saving it
      const newCode = codeDraft.trim().toUpperCase();
      if (isEdit && codeUnlocked && newCode !== projectCode) {
        if (!newCode) { setError(tr('Il codice progetto non può essere vuoto')); return; }
        if (!window.confirm(tr('Confermi la modifica del codice progetto da {from} a {to}?', { from: projectCode || tr('(nessuno)'), to: newCode }))) return;
        payload.project_code = newCode;
      }

      const res = isEdit
        ? await apiService.updateProject(id!, payload)
        : await apiService.createProject(payload);

      if (res.success) {
        navigate(searchParams.get('returnTo') || '/projects');
      } else {
        setError(res.error || tr('Errore durante il salvataggio del progetto'));
      }
    } catch (err: any) {
      setError(err?.message || tr('Errore durante il salvataggio del progetto'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <div className="pf-loading">
      <div className="pf-loading-spinner" />
      <span>{tr('Caricamento dati del progetto...')}</span>
    </div>
  );

  return (
    <div className="pd-page fp-page pf-page">
      <button type="button" className="pd-back" onClick={() => navigate(searchParams.get('returnTo') || '/projects')}>← {tr('Indietro')}</button>

      <header className="pd-hero fp-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-soft">{tr('Progetto')}</span>
            {isEdit && projectCode && <span className="pd-chip pd-chip-code">{projectCode}</span>}
          </div>
          <h1 className="pd-title">{isEdit ? tr('Modifica progetto') : tr('Nuovo progetto')}</h1>
          <p className="pd-subtitle">{isEdit ? tr('Aggiorna i dati di registrazione del progetto') : tr('Registra un nuovo progetto nel sistema')}</p>
        </div>
        <div className="fp-hero-actions">
          <button type="submit" form="project-form" className="pd-btn pd-btn-primary" disabled={saving}>
            {saving ? (
              <><span className="pf-btn-spinner" /> {tr('Salvataggio...')}</>
            ) : (
              <>{isEdit ? tr('Aggiorna progetto') : tr('Salva progetto')}</>
            )}
          </button>
        </div>
      </header>

      {error && (
        <div className="fp-alert fp-alert-error">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          {error}
          <button type="button" className="pf-alert-close" onClick={() => setError('')}>&times;</button>
        </div>
      )}

      <form id="project-form" onSubmit={handleSubmit} className="pf-form fp-stack">
        {/* SECTION 1: Core identification */}
        <div className="pd-card" style={accent(P)}>
          <h3 className="pd-card-title">
            <span className="pd-card-icon" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
            </span>
            <span className="fp-card-head">
              <span>{tr('Identificazione progetto')}</span>
              <small>{tr('Dati principali del progetto e parti coinvolte')}</small>
            </span>
          </h3>
          <div className="pf-card-body">
            <div className="pf-grid pf-grid-3">
              <div className="pf-field pf-span-2">
                <label>{tr('Nome progetto')} <span className="pf-required">*</span></label>
                <input value={form.project_name} onChange={e => handleChange('project_name', e.target.value)} placeholder={tr('Inserisci il nome del progetto')} required />
              </div>
              <div className="pf-field">
                <label>{tr('Data registrazione')}</label>
                <input type="date" value={form.registration_date} onChange={e => handleChange('registration_date', e.target.value)} />
              </div>
            </div>
            <div className="pf-grid pf-grid-3">
              <div className="pf-field">
                <label>{tr('Codice progetto')}</label>
                {isEdit ? (
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <input
                      value={codeDraft}
                      onChange={e => setCodeDraft(e.target.value.toUpperCase())}
                      readOnly={!codeUnlocked}
                      placeholder={projectCode ? '' : tr('Assegnato quando c’è il fornitore')}
                      style={{ flex: 1, fontWeight: 600, background: codeUnlocked ? undefined : '#F7F4F0' }}
                    />
                    {!codeUnlocked && (
                      <button type="button" className="pd-btn pd-btn-sm" onClick={unlockProjectCode}>{tr('Modifica')}</button>
                    )}
                  </div>
                ) : (
                  <input value="" readOnly placeholder={tr('Generato al salvataggio (es. ABK-26-300)')} style={{ background: '#F7F4F0' }} />
                )}
              </div>
              <div className="pf-field">
                <label>{tr('Progetto # (interno)')}</label>
                <input value={isEdit ? projectNumber : ''} readOnly placeholder={tr('Automatico')} style={{ background: '#F7F4F0' }} />
              </div>
              <div className="pf-field">
                <label>{tr('Codice registrazione azienda')}</label>
                <input value={form.company_registration_code} onChange={e => handleChange('company_registration_code', e.target.value)} placeholder={tr('Codice dato dall’azienda (facoltativo)')} />
              </div>
            </div>
            <div className="pf-grid pf-grid-3">
              <div className="pf-field">
                <label>{tr('Fornitore')}</label>
                <select value={form.supplier_id} onChange={e => handleChange('supplier_id', e.target.value)}>
                  <option value="">{tr('Seleziona fornitore...')}</option>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="pf-field">
                <label>{tr('Cliente')}</label>
                <select value={form.client_id} onChange={e => handleChange('client_id', e.target.value)}>
                  <option value="">{tr('Seleziona cliente...')}</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="pf-field">
                <label>{tr('Paese')}</label>
                {isAddingCountry ? (
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <input
                      value={newCountryInput}
                      onChange={e => setNewCountryInput(e.target.value.toUpperCase())}
                      placeholder={tr('NUOVO PAESE')}
                      autoFocus
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newCountryInput.trim()) {
                          handleChange('country', newCountryInput.trim());
                        }
                        setIsAddingCountry(false);
                        setNewCountryInput('');
                      }}
                      style={{ padding: '0.45rem 0.7rem', borderRadius: 8, border: '1px solid #6F303A', background: '#6F303A', color: 'white', cursor: 'pointer', fontSize: '0.8rem' }}
                    >OK</button>
                    <button
                      type="button"
                      onClick={() => { setIsAddingCountry(false); setNewCountryInput(''); }}
                      style={{ padding: '0.45rem 0.7rem', borderRadius: 8, border: '1px solid #d4d1cc', background: 'white', cursor: 'pointer', fontSize: '0.8rem' }}
                    >X</button>
                  </div>
                ) : isDeletingCountry ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div style={{ fontSize: '0.78rem', color: '#666' }}>{tr('Seleziona il paese da rimuovere:')}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      {existingCountries.map(c => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCountryToDelete(c)}
                          style={{
                            padding: '0.3rem 0.6rem', borderRadius: 6, fontSize: '0.78rem', cursor: 'pointer',
                            border: countryToDelete === c ? '1px solid #6F303A' : '1px solid #d4d1cc',
                            background: countryToDelete === c ? 'rgba(111, 48, 58, 0.08)' : 'white',
                            color: countryToDelete === c ? '#6F303A' : '#333',
                          }}
                        >{c}</button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.3rem' }}>
                      <button
                        type="button"
                        disabled={!countryToDelete}
                        onClick={async () => {
                          if (!countryToDelete) return;
                          // Remove country from all projects that have it
                          const toUpdate = allProjects.filter((p: any) => p.country === countryToDelete);
                          for (const p of toUpdate) {
                            await apiService.updateProject(p.id, { country: null });
                          }
                          // If current form has this country, clear it
                          if (form.country === countryToDelete) {
                            handleChange('country', '');
                          }
                          // Refresh project list
                          const projRes = await apiService.getProjects();
                          if (projRes.success && projRes.data) setAllProjects(projRes.data);
                          setCountryToDelete(null);
                          setIsDeletingCountry(false);
                        }}
                        style={{ padding: '0.4rem 0.8rem', borderRadius: 8, border: 'none', background: countryToDelete ? '#6F303A' : '#ccc', color: 'white', cursor: countryToDelete ? 'pointer' : 'not-allowed', fontSize: '0.8rem' }}
                      >{tr('Conferma eliminazione')}</button>
                      <button
                        type="button"
                        onClick={() => { setIsDeletingCountry(false); setCountryToDelete(null); }}
                        style={{ padding: '0.4rem 0.8rem', borderRadius: 8, border: '1px solid #d4d1cc', background: 'white', cursor: 'pointer', fontSize: '0.8rem' }}
                      >{tr('Annulla')}</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <select
                      value={form.country}
                      onChange={e => {
                        if (e.target.value === '__add_new__') {
                          setIsAddingCountry(true);
                          setNewCountryInput('');
                        } else if (e.target.value === '__delete__') {
                          setIsDeletingCountry(true);
                          setCountryToDelete(null);
                        } else {
                          handleChange('country', e.target.value);
                        }
                      }}
                      style={{ flex: 1 }}
                    >
                      <option value="">{tr('Seleziona paese...')}</option>
                      {existingCountries.map(c => <option key={c} value={c}>{c}</option>)}
                      {form.country && !existingCountries.includes(form.country) && (
                        <option value={form.country}>{form.country}</option>
                      )}
                      <option value="__add_new__">{tr('+ Aggiungi nuovo paese...')}</option>
                      <option value="__delete__">{tr('- Rimuovi un paese...')}</option>
                    </select>
                    {form.country && (
                      <button
                        type="button"
                        onClick={() => handleChange('country', '')}
                        style={{ padding: '0.45rem 0.6rem', borderRadius: 8, border: '1px solid #d4d1cc', background: 'white', cursor: 'pointer', fontSize: '0.8rem', color: '#6F303A', flexShrink: 0 }}
                        title={tr('Svuota paese')}
                      >X</button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 2: Status & Classification */}
        <div className="pd-card" style={accent(SPICE)}>
          <h3 className="pd-card-title">
            <span className="pd-card-icon" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
            </span>
            <span className="fp-card-head">
              <span>{tr('Stato e classificazione')}</span>
              <small>{tr('Avanzamento, tipo e stato di registrazione del progetto')}</small>
            </span>
          </h3>
          <div className="pf-card-body">
            <div className="pf-grid pf-grid-3">
              <div className="pf-field">
                <label>{tr('Stato')}</label>
                <select value={form.status} onChange={e => handleChange('status', e.target.value)}>
                  {PROJECT_STATUSES.map(s => <option key={s} value={s}>{tr(s)}</option>)}
                </select>
              </div>
              <div className="pf-field">
                <label>{tr('Fase di sviluppo')}</label>
                <select value={form.project_development} onChange={e => handleChange('project_development', e.target.value)}>
                  <option value="">{tr('Seleziona fase...')}</option>
                  {PROJECT_DEVELOPMENT.map(s => <option key={s} value={s}>{tr(s)}</option>)}
                </select>
              </div>
              <div className="pf-field">
                <label>{tr('Stato registrazione')}</label>
                <select value={form.project_registration} onChange={e => handleChange('project_registration', e.target.value)}>
                  <option value="">{tr('Seleziona...')}</option>
                  {PROJECT_REGISTRATION.map(s => <option key={s} value={s}>{tr(s)}</option>)}
                </select>
              </div>
            </div>
            <div className="pf-grid pf-grid-3">
              <div className="pf-field">
                <label>{tr('Tipo progetto')}</label>
                <select value={form.project_type} onChange={e => handleChange('project_type', e.target.value)}>
                  <option value="">{tr('Seleziona tipo...')}</option>
                  {PROJECT_TYPES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="pf-field">
                <label>{tr('Dettaglio tipo')}</label>
                <select value={form.detail_of_project_type} onChange={e => handleChange('detail_of_project_type', e.target.value)}>
                  <option value="">{tr('Seleziona dettaglio...')}</option>
                  {DETAIL_TYPES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="pf-field">
                <label>{tr('Area destinata')}</label>
                <input value={form.designated_area} onChange={e => handleChange('designated_area', e.target.value)} placeholder={tr('es. Box doccia, Lobby')} />
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 3: Location, People & Products */}
        <div className="pd-card" style={accent(TIGER)}>
          <h3 className="pd-card-title">
            <span className="pd-card-icon" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </span>
            <span className="fp-card-head">
              <span>{tr('Dettagli e soggetti coinvolti')}</span>
              <small>{tr('Luogo, persone coinvolte e informazioni sul prodotto')}</small>
            </span>
          </h3>
          <div className="pf-card-body">
            <div className="pf-grid pf-grid-1">
              <div className="pf-field">
                <label>{tr('Indirizzo progetto')}</label>
                <textarea value={form.project_address} onChange={e => handleChange('project_address', e.target.value)} placeholder={tr('Indirizzo completo del progetto')} rows={2} />
              </div>
            </div>
            <div className="pf-grid pf-grid-3">
              <div className="pf-field">
                <label>{tr('Architetto / Designer')}</label>
                <input value={form.architect_designer} onChange={e => handleChange('architect_designer', e.target.value)} placeholder={tr('Nome')} />
                <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem', alignItems: 'center' }}>
                  <select
                    value=""
                    onChange={e => addArchitectClient(e.target.value)}
                    style={{ flex: 1, fontSize: '0.78rem' }}
                  >
                    <option value="">{tr('— Collega architetto in anagrafica —')}</option>
                    {architectOptions.linked.filter(c => !form.architect_client_ids.includes(c.id)).length > 0 && (
                      <optgroup label={'★ ' + tr('Collegati al cliente')}>
                        {architectOptions.linked.filter(c => !form.architect_client_ids.includes(c.id)).map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </optgroup>
                    )}
                    {architectOptions.others.filter(c => !form.architect_client_ids.includes(c.id)).length > 0 && (
                      <optgroup label={tr('Altri architetti')}>
                        {architectOptions.others.filter(c => !form.architect_client_ids.includes(c.id)).map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <button type="button" title={tr('Aggiungi nuovo architetto')} onClick={() => { setQuickAddTarget('architect'); setQuickAddForm({ name: '', country: '', addToAnagrafica: true }); setQuickAddError(''); }} style={{ flexShrink: 0, padding: '0.3rem 0.6rem', background: '#6F303A', color: 'white', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: '0.9rem', lineHeight: 1 }}>+</button>
                </div>
                {form.architect_client_ids.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.4rem' }}>
                    {form.architect_client_ids.map(cid => {
                      const linked = clients.find(c => c.id === cid);
                      return (
                        <span key={cid} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: '#e8f3f4', color: '#5a2630', borderRadius: 12, padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}>
                          {linked?.name || cid}
                          <button type="button" onClick={() => removeArchitectClient(cid)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#888', padding: 0, lineHeight: 1 }}>✕</button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="pf-field">
                <label>{tr('Developer')}</label>
                <input value={form.developer} onChange={e => handleChange('developer', e.target.value)} placeholder={tr('Nome')} />
                <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem', alignItems: 'center' }}>
                  <select
                    value={form.developer_client_id}
                    onChange={e => {
                      const val = e.target.value;
                      handleChange('developer_client_id', val);
                      if (val) {
                        const linked = clients.find(c => c.id === val);
                        if (linked && !form.developer) handleChange('developer', linked.name);
                      }
                    }}
                    style={{ flex: 1, fontSize: '0.78rem' }}
                  >
                    <option value="">{tr('— Collega developer in anagrafica —')}</option>
                    {developerOptions.linked.length > 0 && (
                      <optgroup label={'★ ' + tr('Collegati al cliente')}>
                        {developerOptions.linked.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </optgroup>
                    )}
                    {developerOptions.others.length > 0 && (
                      <optgroup label={tr('Altri developer')}>
                        {developerOptions.others.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <button type="button" title={tr('Aggiungi nuovo developer')} onClick={() => { setQuickAddTarget('developer'); setQuickAddForm({ name: '', country: '', addToAnagrafica: true }); setQuickAddError(''); }} style={{ flexShrink: 0, padding: '0.3rem 0.6rem', background: '#6F303A', color: 'white', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: '0.9rem', lineHeight: 1 }}>+</button>
                </div>
                {form.developer_client_id && (
                  <button
                    type="button"
                    onClick={() => handleChange('developer_client_id', '')}
                    style={{ marginTop: '0.25rem', fontSize: '0.72rem', background: 'none', border: 'none', color: '#888', cursor: 'pointer', padding: 0 }}
                  >
                    ✕ {tr('Rimuovi collegamento')}
                  </button>
                )}
              </div>
              <div className="pf-field">
                <label>{tr('Impresa')}</label>
                <input value={form.contractor} onChange={e => handleChange('contractor', e.target.value)} placeholder={tr('Nome')} />
              </div>
            </div>
            <div className="pf-separator" />
            <div className="pf-field pf-provisional">
              <div className="pf-provisional-head">
                <label>{tr('Prodotti provvisori')}</label>
                <span className="pf-provisional-hint">{tr('I prodotti definitivi saranno quelli dell\'offerta')}</span>
              </div>
              {form.provisional_items.map((row, i) => (
                <div className="pf-provisional-row" key={i}>
                  <input value={row.item} placeholder={tr('Nome o linea del prodotto')}
                    onChange={e => setForm(f => ({ ...f, provisional_items: f.provisional_items.map((r, k) => k === i ? { ...r, item: e.target.value } : r) }))} />
                  <input value={row.quantity} placeholder={tr('Q.tà')} className="pf-provisional-qty"
                    onChange={e => setForm(f => ({ ...f, provisional_items: f.provisional_items.map((r, k) => k === i ? { ...r, quantity: e.target.value } : r) }))} />
                  {form.provisional_items.length > 1 ? (
                    <button type="button" className="pf-provisional-del" title={tr('Togli riga')}
                      onClick={() => setForm(f => ({ ...f, provisional_items: f.provisional_items.filter((_, k) => k !== i) }))}>✕</button>
                  ) : <span className="pf-provisional-slot" />}
                  {i === form.provisional_items.length - 1 ? (
                    <button type="button" className="pf-provisional-add" title={tr('Aggiungi prodotto')}
                      onClick={() => setForm(f => ({ ...f, provisional_items: [...f.provisional_items, { item: '', quantity: '' }] }))}>+</button>
                  ) : <span className="pf-provisional-slot" />}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* SECTION 4: Financial & Timeline */}
        <div className="pd-grid">
          <div className="pd-card" style={accent(PALM)}>
            <h3 className="pd-card-title">
              <span className="pd-card-icon" aria-hidden>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
              </span>
              <span className="fp-card-head">
                <span>{tr('Dati economici')}</span>
                <small>{tr('Valore del progetto e importi spediti')}</small>
              </span>
            </h3>
            <div className="pf-card-body">
              <div className="pf-grid pf-grid-2">
                <div className="pf-field">
                  <label>{tr('Valore progetto (EUR)')}</label>
                  <div className="pf-input-with-prefix">
                    <span className="pf-prefix">EUR</span>
                    <input
                      type="number"
                      step="0.01"
                      value={form.project_value}
                      onChange={e => handleChange('project_value', e.target.value)}
                      placeholder="0.00"
                      disabled={!form.project_value_manual}
                      style={!form.project_value_manual ? { background: '#f3f1ec', cursor: 'not-allowed' } : undefined}
                    />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.4rem', fontSize: '0.8rem', fontWeight: 400, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={form.project_value_manual}
                      onChange={e => setForm(prev => ({ ...prev, project_value_manual: e.target.checked }))}
                      style={{ width: 'auto', cursor: 'pointer' }}
                    />
                    {tr('Imposta manualmente (altrimenti = somma delle offerte)')}
                  </label>
                </div>
                <div className="pf-field">
                  <label>{tr('Valore totale spedito (EUR)')}</label>
                  <div className="pf-input-with-prefix">
                    <span className="pf-prefix">EUR</span>
                    <input type="number" step="0.01" value={form.total_value_shipped} onChange={e => handleChange('total_value_shipped', e.target.value)} placeholder="0.00" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="pd-card" style={accent(SUDAN)}>
            <h3 className="pd-card-title">
              <span className="pd-card-icon" aria-hidden>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              </span>
              <span className="fp-card-head">
                <span>{tr('Tempistiche')}</span>
                <small>{tr('Mese/anno stimati per ordine e consegna')}</small>
              </span>
            </h3>
            <div className="pf-card-body">
              <div className="pf-grid pf-grid-1">
                <div className="pf-field">
                  <label>{tr('Data ordine stimata')}</label>
                  <MonthYearInput value={form.estimated_order_date} onChange={v => handleChange('estimated_order_date', v)} />
                  <input type="text" placeholder={tr('Nota (es. consegna Q3 2027)')} value={form.estimated_order_note} onChange={e => handleChange('estimated_order_note', e.target.value)} style={{ marginTop: '0.4rem' }} />
                </div>
                <div className="pf-field">
                  <label>{tr('Consegna stimata (dall\'Italia)')}</label>
                  <MonthYearInput value={form.estimated_delivery_date} onChange={v => handleChange('estimated_delivery_date', v)} />
                  <input type="text" placeholder={tr('Nota (es. consegna Q3 2027)')} value={form.estimated_delivery_note} onChange={e => handleChange('estimated_delivery_note', e.target.value)} style={{ marginTop: '0.4rem' }} />
                </div>
                <div className="pf-field">
                  <label>{tr('Arrivo stimato (destinazione)')}</label>
                  <MonthYearInput value={form.estimated_arrival_date} onChange={v => handleChange('estimated_arrival_date', v)} />
                  <input type="text" placeholder={tr('Nota (es. consegna Q3 2027)')} value={form.estimated_arrival_note} onChange={e => handleChange('estimated_arrival_note', e.target.value)} style={{ marginTop: '0.4rem' }} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Notes */}
        <div className="pd-card" style={accent(TEAL)}>
          <h3 className="pd-card-title">
            <span className="pd-card-icon" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            </span>
            <span className="fp-card-head">
              <span>{tr('Note')}</span>
              <small>{tr('Informazioni aggiuntive e osservazioni')}</small>
            </span>
          </h3>
          <div className="pf-card-body">
            <div className="pf-field">
              <textarea value={form.note} onChange={e => handleChange('note', e.target.value)} placeholder={tr('Note aggiuntive, istruzioni particolari o osservazioni...')} rows={3} />
            </div>
          </div>
        </div>

        {/* Bottom actions */}
        <div className="fp-actions">
          <button type="button" className="pd-btn" onClick={() => navigate(searchParams.get('returnTo') || '/projects')}>{tr('Annulla')}</button>
          <button type="submit" className="pd-btn pd-btn-primary" disabled={saving}>
            {saving ? tr('Salvataggio...') : isEdit ? tr('Aggiorna progetto') : tr('Salva progetto')}
          </button>
        </div>
      </form>

      {/* Quick-add client modal */}
      {quickAddTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setQuickAddTarget(null)}>
          <div style={{ background: 'white', borderRadius: 12, padding: '1.5rem', width: 360, maxWidth: '90vw', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: '1rem', fontSize: '1rem' }}>
              {quickAddTarget === 'developer' ? tr('Aggiungi Developer in anagrafica') : tr('Aggiungi Architetto in anagrafica')}
            </h3>
            {quickAddError && <div style={{ color: '#6F303A', fontSize: '0.82rem', marginBottom: '0.75rem' }}>{quickAddError}</div>}
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={{ fontSize: '0.8rem', display: 'block', marginBottom: '0.3rem' }}>{tr('Nome *')}</label>
              <input
                autoFocus
                value={quickAddForm.name}
                onChange={e => setQuickAddForm(prev => ({ ...prev, name: e.target.value }))}
                placeholder={tr('Nome cliente / azienda')}
                style={{ width: '100%', padding: '0.5rem 0.75rem', border: '1px solid #d4d1cc', borderRadius: 8, fontSize: '0.85rem', boxSizing: 'border-box' }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleQuickAdd(); } }}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.83rem', cursor: 'pointer', marginBottom: '0.9rem' }}>
              <input
                type="checkbox"
                checked={quickAddForm.addToAnagrafica}
                onChange={e => setQuickAddForm(prev => ({ ...prev, addToAnagrafica: e.target.checked }))}
                style={{ width: 'auto', cursor: 'pointer' }}
              />
              {tr('Aggiungi all\'anagrafica')}
            </label>
            {quickAddForm.addToAnagrafica && (
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ fontSize: '0.8rem', display: 'block', marginBottom: '0.3rem' }}>{tr('Paese *')}</label>
                <input
                  value={quickAddForm.country}
                  onChange={e => setQuickAddForm(prev => ({ ...prev, country: e.target.value }))}
                  placeholder={tr('es. Italia, Cina…')}
                  list="quickadd-countries"
                  style={{ width: '100%', padding: '0.5rem 0.75rem', border: '1px solid #d4d1cc', borderRadius: 8, fontSize: '0.85rem', boxSizing: 'border-box' }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleQuickAdd(); } }}
                />
                {/* Suggest the country names already in use, so the same country is not written two ways */}
                <datalist id="quickadd-countries">
                  {Array.from(new Set(clients.map((c: any) => c.country).filter(Boolean))).sort().map((c: any) => <option key={c} value={c} />)}
                </datalist>
                <div style={{ marginTop: '0.75rem' }}>
                  <SupplierPicker selected={quickAddCompanyIds} onChange={setQuickAddCompanyIds} />
                </div>
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setQuickAddTarget(null)} style={{ padding: '0.5rem 1rem', border: '1px solid #d4d1cc', borderRadius: 8, background: '#f5f3f0', cursor: 'pointer', fontSize: '0.85rem' }}>{tr('Annulla')}</button>
              <button type="button" onClick={handleQuickAdd} disabled={quickAddSaving} style={{ padding: '0.5rem 1.2rem', background: '#6F303A', color: 'white', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: '0.85rem' }}>
                {quickAddSaving ? tr('Salvo...') : tr('Aggiungi')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectForm;
