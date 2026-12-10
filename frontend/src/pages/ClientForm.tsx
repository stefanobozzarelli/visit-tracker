import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, ClientContact, Company } from '../types';
import { tr } from '../i18n';
import { CountrySelect } from '../components/CountrySelect';
import '../styles/ProjectDetail.css';
import '../styles/restyle/FormChrome.css';
import '../styles/ClientForm.css';

const EMPTY_CONTACT = { name: '', role: '', email: '', phone: '', wechat: '', notes: '' };

export const ClientForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  // Opened from another page (e.g. a client meeting): go back there when done
  const back = (() => { const b = searchParams.get('back') || ''; return b.startsWith('/') && !b.startsWith('//') ? b : ''; })();
  // Back to the list, opened on the client just saved
  const leave = (focusId?: string) => {
    if (back) navigate(back, { state: searchParams.get('focus') ? { focusId: searchParams.get('focus') } : undefined });
    else navigate('/contacts', { state: focusId ? { focusId } : undefined });
  };
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';
  const isEdit = !!id;

  // Data
  const [companies, setCompanies] = useState<Company[]>([]);
  const [userAreaCompanyIds, setUserAreaCompanyIds] = useState<string[]>([]);
  const [userAreaCountries, setUserAreaCountries] = useState<string[]>([]);

  // Form
  const [formData, setFormData] = useState({ name: '', country: '', city: '', notes: '', role: 'cliente', has_showroom: false });
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);

  // Contact editing
  const [showContactForm, setShowContactForm] = useState(false);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactForm, setContactForm] = useState(EMPTY_CONTACT);
  const [pendingCardFront, setPendingCardFront] = useState<File | null>(null);
  const [pendingCardBack, setPendingCardBack] = useState<File | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrInfo, setOcrInfo] = useState('');
  const [editContacts, setEditContacts] = useState<ClientContact[]>([]);

  // UI
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => { loadData(); }, [id]);

  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 4000); return () => clearTimeout(t); }
  }, [success]);

  const loadData = async () => {
    try {
      setLoading(true);
      // Load companies
      try {
        const r = await apiService.getCompanies();
        if (r.success && r.data) setCompanies(r.data);
      } catch {}

      // Load user areas
      if (!isAdmin) {
        try {
          const r = await apiService.getMyAreas();
          if (r.success && r.data) {
            setUserAreaCompanyIds(r.data.companies?.map((c: any) => c.id) || []);
            setUserAreaCountries(r.data.countries || []);
          }
        } catch {}
      }

      // Load client if editing
      if (isEdit) {
        try {
          const r = await apiService.getClient(id!);
          if (r.success && r.data) {
            const client = r.data;
            setFormData({
              name: client.name,
              country: client.country,
              city: client.city || '',
              notes: client.notes || '',
              role: (client as any).role || 'cliente',
              has_showroom: (client as any).has_showroom || false,
            });
            setSelectedCompanyIds((client as any).clientCompanies?.map((cc: any) => cc.company_id || cc.company?.id) || []);
            setEditContacts(client.contacts || []);
          }
        } catch (err) {
          setError((err as Error).message);
        }
      }
    } catch {
      setError(tr('Errore nel caricamento dei dati'));
    } finally {
      setLoading(false);
    }
  };


  // Suppliers filtered for form (non-admin sees only their area suppliers)
  const formSuppliers = useMemo(() => {
    if (isAdmin) return companies;
    if (userAreaCompanyIds.length === 0) return companies;
    return companies.filter(c => userAreaCompanyIds.includes(c.id));
  }, [companies, userAreaCompanyIds, isAdmin]);

  // Suppliers of this client outside the user's areas (followed by colleagues): shown locked, kept on save
  const lockedSuppliers = useMemo(() => {
    if (isAdmin || user?.role === 'manager' || !isEdit) return [];
    const shown = new Set(formSuppliers.map(c => c.id));
    return selectedCompanyIds
      .filter(cid => !shown.has(cid))
      .map(cid => companies.find(c => c.id === cid))
      .filter((c): c is Company => !!c);
  }, [isAdmin, user?.role, isEdit, formSuppliers, selectedCompanyIds, companies]);

  // Only one supplier available: tick it, so a new client is never left without one
  useEffect(() => {
    if (formSuppliers.length === 1 && selectedCompanyIds.length === 0 && !isEdit) setSelectedCompanyIds([formSuppliers[0].id]);
  }, [formSuppliers]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCompanyIds.length === 0) {
      setError(tr('Scegli almeno un fornitore per il cliente'));
      return;
    }
    try {
      setSaving(true);
      let savedId = id;
      if (isEdit) {
        await apiService.updateClient(id!, { ...formData, company_ids: selectedCompanyIds });
        setSuccess(tr('Cliente aggiornato'));
      } else {
        const r: any = await apiService.createClient(formData.name, formData.country, formData.notes, formData.role, selectedCompanyIds, formData.city, formData.has_showroom);
        savedId = r?.data?.id;
        setSuccess(tr('Cliente creato'));
      }
      setTimeout(() => leave(savedId), 700);
    } catch (err) {
      const msg = (err as Error).message || '';
      setError(msg.includes('companies from your areas') ? tr('Puoi aggiungere solo i fornitori delle tue aree') : msg);
    } finally {
      setSaving(false);
    }
  };

  // Quando si seleziona il FRONTE: salva il file e lancia l'OCR per precompilare i campi.
  const handleFrontCardSelected = async (file: File | null) => {
    setPendingCardFront(file);
    setOcrInfo('');
    if (!file) return;
    try {
      setOcrLoading(true);
      const res = await apiService.ocrBusinessCard(file);
      if (res.success && res.data) {
        const d = res.data;
        // Precompila SOLO i campi vuoti, così non sovrascrive ciò che hai già scritto a mano.
        setContactForm(prev => ({
          name: prev.name || d.name || '',
          role: prev.role || d.role || '',
          email: prev.email || d.email || '',
          phone: prev.phone || d.phone || '',
          wechat: prev.wechat || d.wechat || '',
          notes: prev.notes || d.notes || '',
        }));
        setOcrInfo(tr('Campi compilati dal biglietto — controlla e modifica se serve.'));
      } else {
        setOcrInfo(tr('OCR non riuscito: compila i campi a mano.'));
      }
    } catch {
      setOcrInfo(tr('OCR non riuscito: compila i campi a mano.'));
    } finally {
      setOcrLoading(false);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !contactForm.name.trim()) return;
    try {
      let contactId = editingContactId;
      if (editingContactId) {
        await apiService.updateClientContact(editingContactId, contactForm);
        setSuccess(tr('Contatto aggiornato'));
      } else {
        await apiService.addClientContact(id, contactForm);
        setSuccess(tr('Contatto aggiunto'));
        // Trova l'id del contatto appena creato per caricare i biglietti
        const reloadRes = await apiService.getClient(id);
        const newContact = (reloadRes.data?.contacts || []).find((c: any) => c.name === contactForm.name.trim());
        contactId = newContact?.id || null;
      }
      if (contactId) {
        if (pendingCardFront) await apiService.uploadBusinessCard(id, contactId, pendingCardFront, 'front');
        if (pendingCardBack) await apiService.uploadBusinessCard(id, contactId, pendingCardBack, 'back');
      }
      setContactForm(EMPTY_CONTACT);
      setPendingCardFront(null);
      setPendingCardBack(null);
      setOcrInfo('');
      setEditingContactId(null);
      setShowContactForm(false);
      const r = await apiService.getClient(id);
      if (r.success && r.data) setEditContacts(r.data.contacts || []);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!window.confirm(tr('Eliminare questo contatto?'))) return;
    try {
      await apiService.deleteClientContact(contactId);
      setEditContacts(prev => prev.filter(c => c.id !== contactId));
      setSuccess(tr('Contatto eliminato'));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBusinessCardUpload = async (contactId: string, file: File, side: 'front' | 'back' = 'front') => {
    if (!id) return;
    try {
      await apiService.uploadBusinessCard(id, contactId, file, side);
      const r = await apiService.getClient(id);
      if (r.success && r.data) setEditContacts(r.data.contacts || []);
      setSuccess(side === 'back' ? tr('Retro biglietto caricato') : tr('Fronte biglietto caricato'));
    } catch {
      setError(tr('Errore nel caricamento del biglietto da visita'));
    }
  };

  if (loading) {
    return <div className="pd-page fc-page cf-page"><div className="fc-loading">{tr('Caricamento...')}</div></div>;
  }

  return (
    <div className="pd-page fc-page cf-page">
      <button type="button" className="pd-back" onClick={() => leave(id)}>
        {tr('← Indietro')}
      </button>

      {/* Header */}
      <header className="pd-hero fc-hero">
        <div className="fc-hero-main">
          <span className="fc-hero-icon" aria-hidden>◉</span>
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{tr('Cliente')}</span>
              {isEdit && formData.country && <span className="pd-chip">{formData.country}</span>}
            </div>
            <h1 className="pd-title">{isEdit ? tr('Modifica cliente') : tr('Aggiungi nuovo cliente')}</h1>
            <p className="pd-subtitle">
              {isEdit && formData.name ? formData.name : tr('Compila i dati e salva')}
            </p>
          </div>
        </div>
      </header>

      {error && <div className="fc-alert fc-alert-error">{error}</div>}
      {success && <div className="fc-alert fc-alert-success">{success}</div>}

      {/* Form */}
      <form onSubmit={handleSubmit}>
        <div className="fc-stack">
          <section className="pd-card fc-red">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Anagrafica')}</h3>
            <div className="fc-grid">
              <div className="fc-field">
                <label>{tr('Nome cliente *')}</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>
              <div className="fc-field">
                <label>{tr('Tipo')}</label>
                <select
                  value={formData.role}
                  onChange={e => setFormData({ ...formData, role: e.target.value })}
                >
                  <option value="cliente">{tr('Cliente')}</option>
                  <option value="developer">{tr('Developer')}</option>
                  <option value="architetto-designer">{tr('Architetto/Designer')}</option>
                  <option value="other">{tr('Altro')}</option>
                </select>
              </div>
              <div className="fc-field">
                <label>{tr('Paese *')}</label>
                <CountrySelect
                  value={formData.country}
                  onChange={country => setFormData(f => ({ ...f, country }))}
                  limitTo={isAdmin || user?.role === 'manager' ? undefined : userAreaCountries}
                  required
                />
              </div>
              <div className="fc-field">
                <label>{tr('Città')}</label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={e => setFormData({ ...formData, city: e.target.value })}
                  placeholder={tr('Città...')}
                />
              </div>
            </div>
            <label className="fc-check">
              <input
                type="checkbox"
                checked={formData.has_showroom}
                onChange={e => setFormData({ ...formData, has_showroom: e.target.checked })}
              />
              <span>{tr('Ha uno showroom')}</span>
            </label>
          </section>

          {/* Suppliers */}
          <section className="pd-card fc-spice">
            <div className="fc-card-head">
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>●</span>{tr('Fornitori')}</h3>
              {selectedCompanyIds.length > 0 && (
                <span className="fc-count">
                  {selectedCompanyIds.length !== 1 ? tr('{n} fornitori selezionati', { n: selectedCompanyIds.length }) : tr('{n} fornitore selezionato', { n: 1 })}
                </span>
              )}
            </div>
            <div className="fc-chips">
              {formSuppliers.map(supplier => {
                const isSelected = selectedCompanyIds.includes(supplier.id);
                return (
                  <label
                    key={supplier.id}
                    className={`fc-chip${isSelected ? ' selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={e => {
                        if (e.target.checked) {
                          setSelectedCompanyIds(prev => [...prev, supplier.id]);
                        } else {
                          setSelectedCompanyIds(prev =>
                            prev.filter(id => id !== supplier.id)
                          );
                        }
                      }}
                    />
                    {supplier.name}
                  </label>
                );
              })}
              {lockedSuppliers.map(supplier => (
                <label
                  key={supplier.id}
                  className="fc-chip selected fc-chip-locked"
                  title={tr('Fornitore seguito da un collega: resta collegato al cliente')}
                >
                  <input type="checkbox" checked disabled readOnly />
                  {supplier.name}
                </label>
              ))}
            </div>
          </section>

          <section className="pd-card fc-tiger">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Note')}</h3>
            <div className="fc-field">
              <textarea
                value={formData.notes}
                onChange={e => setFormData({ ...formData, notes: e.target.value })}
                rows={3}
                aria-label={tr('Note')}
              />
            </div>
          </section>
        </div>

        <div className="fc-actions">
          <button
            type="button"
            className="pd-btn"
            onClick={() => leave(id)}
            disabled={saving}
          >
            {tr('Annulla')}
          </button>
          <button type="submit" className="pd-btn pd-btn-primary" disabled={saving}>
            {saving ? tr('Salvataggio...') : isEdit ? tr('Salva modifiche') : tr('Crea cliente')}
          </button>
        </div>
      </form>

      {/* Contacts section (only in edit mode) */}
      {isEdit && (
        <section className="pd-panel fc-aqua cf-contacts-panel">
          <div className="pd-panel-head">
            <h2>{tr('Contatti')} <span className="fc-count">({editContacts.length})</span></h2>
            <button
              type="button"
              className="pd-btn pd-btn-primary pd-btn-sm"
              onClick={() => {
                setContactForm(EMPTY_CONTACT);
                setEditingContactId(null);
                setShowContactForm(true);
              }}
            >
              {tr('+ Aggiungi contatto')}
            </button>
          </div>

          {showContactForm && (
            <form onSubmit={handleContactSubmit} className="fc-subpanel">
              <div className="fc-grid-3">
                <div className="fc-field">
                  <label>{tr('Nome *')}</label>
                  <input
                    type="text"
                    value={contactForm.name}
                    onChange={e => setContactForm({ ...contactForm, name: e.target.value })}
                    required
                  />
                </div>
                <div className="fc-field">
                  <label>{tr('Ruolo / Qualifica')}</label>
                  <input
                    type="text"
                    value={contactForm.role}
                    onChange={e => setContactForm({ ...contactForm, role: e.target.value })}
                    placeholder={tr('es. Sales Manager')}
                  />
                </div>
                <div className="fc-field">
                  <label>Email</label>
                  <input
                    type="email"
                    value={contactForm.email}
                    onChange={e => setContactForm({ ...contactForm, email: e.target.value })}
                  />
                </div>
                <div className="fc-field">
                  <label>{tr('Telefono')}</label>
                  <input
                    type="tel"
                    value={contactForm.phone}
                    onChange={e => setContactForm({ ...contactForm, phone: e.target.value })}
                  />
                </div>
                <div className="fc-field">
                  <label>WeChat</label>
                  <input
                    type="text"
                    value={contactForm.wechat}
                    onChange={e => setContactForm({ ...contactForm, wechat: e.target.value })}
                  />
                </div>
                <div className="fc-field">
                  <label>{tr('Note')}</label>
                  <input
                    type="text"
                    value={contactForm.notes}
                    onChange={e => setContactForm({ ...contactForm, notes: e.target.value })}
                  />
                </div>
              </div>
              <div className="fc-grid">
                <div className="fc-field">
                  <label>{tr('Biglietto da visita — Fronte (OCR automatico)')}</label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={e => handleFrontCardSelected(e.target.files?.[0] || null)}
                  />
                  {ocrLoading && <div className="cf-file-attached">{tr('⏳ Lettura biglietto in corso…')}</div>}
                  {!ocrLoading && pendingCardFront && (
                    <div className="cf-file-attached">📎 {pendingCardFront.name}</div>
                  )}
                  {ocrInfo && <div className="cf-file-attached">{ocrInfo}</div>}
                </div>
                <div className="fc-field">
                  <label>{tr('Biglietto da visita — Retro')}</label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={e => setPendingCardBack(e.target.files?.[0] || null)}
                  />
                  {pendingCardBack && (
                    <div className="cf-file-attached">📎 {pendingCardBack.name}</div>
                  )}
                </div>
              </div>
              <div className="fc-actions-inline">
                <button type="submit" className="pd-btn pd-btn-primary pd-btn-sm">
                  {editingContactId ? tr('Salva') : tr('Aggiungi')}
                </button>
                <button
                  type="button"
                  className="pd-btn pd-btn-sm"
                  onClick={() => {
                    setShowContactForm(false);
                    setEditingContactId(null);
                    setContactForm(EMPTY_CONTACT);
                  }}
                >
                  {tr('Annulla')}
                </button>
              </div>
            </form>
          )}

          {editContacts.length === 0 && !showContactForm && (
            <p className="pd-empty">{tr('Nessun contatto')}</p>
          )}

          <div className="pd-list">
            {editContacts.map(contact => (
              <div key={contact.id} className="pd-row pd-row-static cf-contact-item">
                <div className="cf-contact-info">
                  <strong>{contact.name}</strong>
                  <small>
                    {[contact.role, contact.email, contact.phone]
                      .filter(Boolean)
                      .join(' · ') || tr('Nessun dettaglio')}
                  </small>
                  {(contact as any).business_card_filename && (
                    <div className="cf-contact-card">
                      📎 {tr('Fronte:')} {(contact as any).business_card_filename}
                    </div>
                  )}
                  {(contact as any).business_card_back_filename && (
                    <div className="cf-contact-card">
                      📎 {tr('Retro:')} {(contact as any).business_card_back_filename}
                    </div>
                  )}
                </div>
                <div className="cf-contact-actions">
                  <label className="pd-btn pd-btn-sm">
                    📎 {tr('Fronte')}
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      style={{ display: 'none' }}
                      onChange={e => {
                        if (e.target.files?.[0])
                          handleBusinessCardUpload(contact.id, e.target.files[0], 'front');
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <label className="pd-btn pd-btn-sm">
                    📎 {tr('Retro')}
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      style={{ display: 'none' }}
                      onChange={e => {
                        if (e.target.files?.[0])
                          handleBusinessCardUpload(contact.id, e.target.files[0], 'back');
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="pd-btn pd-btn-sm"
                    onClick={() => {
                      setEditingContactId(contact.id);
                      setContactForm({
                        name: contact.name || '',
                        role: contact.role || '',
                        email: contact.email || '',
                        phone: contact.phone || '',
                        wechat: contact.wechat || '',
                        notes: contact.notes || '',
                      });
                      setShowContactForm(true);
                    }}
                  >
                    {tr('Modifica')}
                  </button>
                  <button
                    type="button"
                    className="pd-btn pd-btn-sm fc-btn-danger"
                    onClick={() => handleDeleteContact(contact.id)}
                  >
                    {tr('Elimina')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
