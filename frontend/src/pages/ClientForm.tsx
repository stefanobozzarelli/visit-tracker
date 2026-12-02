import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, ClientContact, Company } from '../types';
import { tr } from '../i18n';
import '../styles/ClientForm.css';

const EMPTY_CONTACT = { name: '', role: '', email: '', phone: '', wechat: '', notes: '' };

export const ClientForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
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
  const [isAddingCountry, setIsAddingCountry] = useState(false);
  const [newCountryInput, setNewCountryInput] = useState('');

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

  // Countries for filter and form
  const countries = useMemo(() => {
    const countrySet = new Set<string>();
    // Include user's area countries
    for (const c of userAreaCountries) countrySet.add(c);
    // For admin/manager: include all common countries
    if (isAdmin || user?.role === 'manager') {
      ['China', 'South Korea', 'Japan', 'Taiwan', 'Hong Kong', 'Singapore', 'Thailand', 'Vietnam', 'Malaysia', 'Indonesia', 'Philippines', 'India', 'Cambodia', 'Myanmar', 'Laos', 'Australia', 'New Zealand', 'Mongolia', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Pakistan', 'UAE', 'Saudi Arabia', 'Qatar', 'Bahrain', 'Kuwait', 'Oman', 'Italy', 'USA', 'UK', 'Germany', 'France', 'Spain', 'Brazil', 'Mexico', 'Canada', 'Russia', 'Turkey'].forEach(c => countrySet.add(c));
    }
    // Also include formData.country if set but not in the list
    if (formData.country && !countrySet.has(formData.country)) {
      countrySet.add(formData.country);
    }
    return Array.from(countrySet).sort();
  }, [userAreaCountries, formData.country, isAdmin, user?.role]);

  // Suppliers filtered for form (non-admin sees only their area suppliers)
  const formSuppliers = useMemo(() => {
    if (isAdmin) return companies;
    if (userAreaCompanyIds.length === 0) return companies;
    return companies.filter(c => userAreaCompanyIds.includes(c.id));
  }, [companies, userAreaCompanyIds, isAdmin]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      if (isEdit) {
        await apiService.updateClient(id!, { ...formData, company_ids: selectedCompanyIds });
        setSuccess(tr('Cliente aggiornato'));
      } else {
        await apiService.createClient(formData.name, formData.country, formData.notes, formData.role, selectedCompanyIds, formData.city, formData.has_showroom);
        setSuccess(tr('Cliente creato'));
      }
      setTimeout(() => navigate('/contacts'), 1500);
    } catch (err) {
      setError((err as Error).message);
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
    return <div className="cf-page"><div className="cf-loading">{tr('Caricamento...')}</div></div>;
  }

  return (
    <div className="cf-page">
      {/* Header */}
      <div className="cf-header">
        <button className="cf-back" onClick={() => navigate('/contacts')}>
          {tr('← Indietro')}
        </button>
        <h1>{isEdit ? tr('Modifica cliente') : tr('Aggiungi nuovo cliente')}</h1>
      </div>

      {error && <div className="cf-alert cf-alert-error">{error}</div>}
      {success && <div className="cf-alert cf-alert-success">{success}</div>}

      {/* Form */}
      <div className="cf-card">
        <form onSubmit={handleSubmit}>
          <div className="cf-form-row">
            <div className="cf-form-group">
              <label>{tr('Nome cliente *')}</label>
              <input
                type="text"
                value={formData.name}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                required
              />
            </div>
            <div className="cf-form-group">
              <label>{tr('Paese *')}</label>
              {isAddingCountry ? (
                <div className="cf-country-add">
                  <input
                    type="text"
                    value={newCountryInput}
                    onChange={e => setNewCountryInput(e.target.value)}
                    placeholder={tr('Nome del nuovo paese...')}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="cf-country-btn"
                    onClick={() => {
                      if (newCountryInput.trim()) {
                        setFormData({ ...formData, country: newCountryInput.trim() });
                        setIsAddingCountry(false);
                        setNewCountryInput('');
                      }
                    }}
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    className="cf-country-btn cancel"
                    onClick={() => {
                      setIsAddingCountry(false);
                      setNewCountryInput('');
                    }}
                  >
                    X
                  </button>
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
                  {countries.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__add_new__">{tr('+ Aggiungi nuovo paese...')}</option>
                </select>
              )}
            </div>
            <div className="cf-form-group">
              <label>{tr('Città')}</label>
              <input
                type="text"
                value={formData.city}
                onChange={e => setFormData({ ...formData, city: e.target.value })}
                placeholder={tr('Città...')}
              />
            </div>
            <div className="cf-form-group">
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
          </div>

          <div className="cf-form-group">
            <label>{tr('Note')}</label>
            <textarea
              value={formData.notes}
              onChange={e => setFormData({ ...formData, notes: e.target.value })}
              rows={2}
            />
          </div>

          {/* Showroom toggle */}
          <div className="cf-form-group">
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

          {/* Suppliers */}
          <div className="cf-form-group">
            <label>{tr('Fornitori')}</label>
            <div className="cf-suppliers-grid">
              {formSuppliers.map(supplier => {
                const isSelected = selectedCompanyIds.includes(supplier.id);
                return (
                  <label
                    key={supplier.id}
                    className={`cf-supplier-item${isSelected ? ' selected' : ''}`}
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
            </div>
            {selectedCompanyIds.length > 0 && (
              <div className="cf-supplier-count">
                {selectedCompanyIds.length !== 1 ? tr('{n} fornitori selezionati', { n: selectedCompanyIds.length }) : tr('{n} fornitore selezionato', { n: 1 })}
              </div>
            )}
          </div>

          <div className="cf-form-actions">
            <button type="submit" className="cf-btn-save" disabled={saving}>
              {saving ? tr('Salvataggio...') : isEdit ? tr('Salva modifiche') : tr('Crea cliente')}
            </button>
            <button
              type="button"
              className="cf-btn-cancel"
              onClick={() => navigate('/contacts')}
              disabled={saving}
            >
              {tr('Annulla')}
            </button>
          </div>
        </form>

        {/* Contacts section (only in edit mode) */}
        {isEdit && (
          <div className="cf-contacts-section">
            <div className="cf-contacts-header">
              <h3>{tr('Contatti')} ({editContacts.length})</h3>
              <button
                type="button"
                className="cf-btn-new"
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
              <form onSubmit={handleContactSubmit} className="cf-contact-form">
                <div className="cf-contact-form-grid">
                  <div className="cf-form-group">
                    <label>{tr('Nome *')}</label>
                    <input
                      type="text"
                      value={contactForm.name}
                      onChange={e => setContactForm({ ...contactForm, name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="cf-form-group">
                    <label>{tr('Ruolo / Qualifica')}</label>
                    <input
                      type="text"
                      value={contactForm.role}
                      onChange={e => setContactForm({ ...contactForm, role: e.target.value })}
                      placeholder={tr('es. Sales Manager')}
                    />
                  </div>
                  <div className="cf-form-group">
                    <label>Email</label>
                    <input
                      type="email"
                      value={contactForm.email}
                      onChange={e => setContactForm({ ...contactForm, email: e.target.value })}
                    />
                  </div>
                  <div className="cf-form-group">
                    <label>{tr('Telefono')}</label>
                    <input
                      type="tel"
                      value={contactForm.phone}
                      onChange={e => setContactForm({ ...contactForm, phone: e.target.value })}
                    />
                  </div>
                  <div className="cf-form-group">
                    <label>WeChat</label>
                    <input
                      type="text"
                      value={contactForm.wechat}
                      onChange={e => setContactForm({ ...contactForm, wechat: e.target.value })}
                    />
                  </div>
                  <div className="cf-form-group">
                    <label>{tr('Note')}</label>
                    <input
                      type="text"
                      value={contactForm.notes}
                      onChange={e => setContactForm({ ...contactForm, notes: e.target.value })}
                    />
                  </div>
                </div>
                <div className="cf-contact-form-grid">
                  <div className="cf-form-group">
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
                    {ocrInfo && <div className="cf-file-attached" style={{ color: 'var(--color-info, #6f303a)' }}>{ocrInfo}</div>}
                  </div>
                  <div className="cf-form-group">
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
                <div className="cf-form-actions">
                  <button type="submit" className="cf-btn-save">
                    {editingContactId ? tr('Salva') : tr('Aggiungi')}
                  </button>
                  <button
                    type="button"
                    className="cf-btn-cancel"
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

            <div className="cf-contacts-list">
              {editContacts.map(contact => (
                <div key={contact.id} className="cf-contact-item">
                  <div className="cf-contact-info">
                    <div className="cf-contact-name">{contact.name}</div>
                    <div className="cf-contact-details">
                      {[contact.role, contact.email, contact.phone]
                        .filter(Boolean)
                        .join(' · ') || tr('Nessun dettaglio')}
                    </div>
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
                    <label className="cf-contact-action-btn upload">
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
                    <label className="cf-contact-action-btn upload">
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
                      className="cf-contact-action-btn edit"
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
                      className="cf-contact-action-btn delete"
                      onClick={() => handleDeleteContact(contact.id)}
                    >
                      {tr('Elimina')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
