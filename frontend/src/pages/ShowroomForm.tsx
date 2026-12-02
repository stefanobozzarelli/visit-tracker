import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, Company } from '../types';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/restyle/FormChrome.css';
import '../styles/ShowroomForm.css';

const AREA_OPTIONS = ['East China', 'North China', 'South China', 'Other'];

export const ShowroomForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(id);
  const { user } = useAuth();

  // Data
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  // Form state
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<string>('none');
  const [type, setType] = useState<string>('');
  const [sqm, setSqm] = useState<string>('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [area, setArea] = useState('');
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [notes, setNotes] = useState('');

  // UI
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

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
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);

      // Load clients
      try {
        const r = await apiService.getClients();
        if (r.success && r.data) {
          setClients(r.data.sort((a: Client, b: Client) => a.name.localeCompare(b.name)));
          if (!isEdit) {
            const urlClientId = searchParams.get('clientId');
            if (urlClientId) setClientId(urlClientId);
          }
        }
      } catch {}

      // Load companies
      try {
        const r = await apiService.getCompanies();
        if (r.success && r.data) {
          setCompanies(r.data.sort((a: Company, b: Company) => a.name.localeCompare(b.name)));
        }
      } catch {}

      // Load showroom in edit mode
      if (isEdit && id) {
        try {
          const r = await apiService.getShowroom(id);
          if (r.success && r.data) {
            const sr = r.data;
            setClientId(sr.client_id || '');
            setCompanyId(sr.company_id || '');
            setName(sr.name || '');
            setStatus(sr.status || 'none');
            setType(sr.type || '');
            setSqm(sr.sqm != null ? String(sr.sqm) : '');
            setAddress(sr.address || '');
            setCity(sr.city || '');
            setProvince(sr.province || '');
            setArea(sr.area || '');
            setLatitude(sr.latitude != null ? String(sr.latitude) : '');
            setLongitude(sr.longitude != null ? String(sr.longitude) : '');
            setNotes(sr.notes || '');
          }
        } catch {
          setError(tr('Errore nel caricamento dello showroom'));
        }
      }
    } finally {
      setLoading(false);
    }
  };

  // ---- Submit ----
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const payload: any = {
        client_id: clientId,
        company_id: companyId || undefined,
        name,
        status,
        type: type || undefined,
        sqm: sqm ? Number(sqm) : undefined,
        address: address || undefined,
        city: city || undefined,
        province: province || undefined,
        area: area || undefined,
        latitude: latitude ? Number(latitude) : undefined,
        longitude: longitude ? Number(longitude) : undefined,
        notes: notes || undefined,
      };

      if (isEdit && id) {
        const res = await apiService.updateShowroom(id, payload);
        if (res.success) {
          setSuccess(tr('Showroom aggiornato'));
          navigate(`/showrooms/${id}`);
        } else {
          setError(res.error || tr('Errore nell\'aggiornamento dello showroom'));
        }
      } else {
        const res = await apiService.createShowroom(payload);
        if (res.success && res.data) {
          setSuccess(tr('Showroom creato'));
          navigate(`/showrooms/${res.data.id}`);
        } else {
          setError(res.error || tr('Errore nella creazione dello showroom'));
        }
      }
    } catch (err: any) {
      const serverError = err?.response?.data?.error;
      const message = serverError || err?.message || tr('Errore nel salvataggio dello showroom');
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  // ---- Render ----
  if (loading) {
    return <div className="srf-page pd-page fc-page"><div className="fc-loading">{tr('Caricamento...')}</div></div>;
  }

  return (
    <div className="srf-page pd-page fc-page">
      <button type="button" className="pd-back" onClick={() => navigate(-1)}>
        &larr; {tr('Indietro')}
      </button>

      {/* Header */}
      <header className="pd-hero fc-hero">
        <div className="fc-hero-main">
          <span className="fc-hero-icon" aria-hidden>▦</span>
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{tr('Showroom')}</span>
              {status === 'open' && <span className="pd-status ok"><i />{tr('In attività')}</span>}
              {status === 'opening' && <span className="pd-status pause"><i />{tr('In apertura')}</span>}
              {status === 'closed' && <span className="pd-status stop"><i />{tr('Chiuso')}</span>}
            </div>
            <h1 className="pd-title">{isEdit ? tr('Modifica showroom') : tr('Nuovo showroom')}</h1>
            <p className="pd-subtitle">
              {[name, clients.find(c => c.id === clientId)?.name, city].filter(Boolean).join(' · ') || tr('Cliente, posizione e caratteristiche dello showroom')}
            </p>
          </div>
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="fc-alert fc-alert-error">{error}</div>}
      {success && <div className="fc-alert fc-alert-success">{success}</div>}

      {/* Form */}
        <form onSubmit={handleSubmit}>
          <div className="fc-stack">
          <section className="pd-card fc-red">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Informazioni di base')}</h3>
          <div className="fc-grid">
            <div className="fc-field">
              <label>{tr('Cliente *')}</label>
              <select value={clientId} onChange={e => setClientId(e.target.value)} required>
                <option value="">{tr('Seleziona un cliente')}</option>
                {clients.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="fc-field">
              <label>{tr('Fornitore')}</label>
              <select value={companyId} onChange={e => setCompanyId(e.target.value)}>
                <option value="">{tr('Seleziona un fornitore')}</option>
                {companies.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="fc-field">
              <label>{tr('Nome *')}</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={tr('Nome showroom...')}
                required
              />
            </div>
            <div className="fc-field">
              <label>{tr('Stato')}</label>
              <select value={status} onChange={e => setStatus(e.target.value)}>
                <option value="none">{tr('Nessuno')}</option>
                <option value="open">{tr('In attività')}</option>
                <option value="closed">{tr('Chiuso')}</option>
                <option value="opening">{tr('In apertura')}</option>
              </select>
            </div>
            <div className="fc-field">
              <label>{tr('Tipo')}</label>
              <select value={type} onChange={e => setType(e.target.value)}>
                <option value="">{tr('Seleziona tipo')}</option>
                <option value="shop_in_shop">{tr('Shop in Shop')}</option>
                <option value="dedicated">{tr('Dedicato')}</option>
              </select>
            </div>
            <div className="fc-field">
              <label>{tr('Mq')}</label>
              <input
                type="number"
                value={sqm}
                onChange={e => setSqm(e.target.value)}
                placeholder={tr('Metri quadrati...')}
                min="0"
              />
            </div>
          </div>
          </section>

          <section className="pd-card fc-spice">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>●</span>{tr('Posizione')}</h3>
          <div className="fc-field">
            <label>{tr('Indirizzo')}</label>
            <textarea
              value={address}
              onChange={e => setAddress(e.target.value)}
              rows={2}
              placeholder={tr('Indirizzo completo...')}
            />
          </div>

          <div className="fc-grid-3">
            <div className="fc-field">
              <label>{tr('Città')}</label>
              <input
                type="text"
                value={city}
                onChange={e => setCity(e.target.value)}
                placeholder={tr('Città...')}
              />
            </div>
            <div className="fc-field">
              <label>{tr('Provincia')}</label>
              <input
                type="text"
                value={province}
                onChange={e => setProvince(e.target.value)}
                placeholder={tr('Provincia...')}
              />
            </div>
            <div className="fc-field">
              <label>{tr('Area')}</label>
              <select value={area} onChange={e => setArea(e.target.value)}>
                <option value="">{tr('Seleziona area')}</option>
                {AREA_OPTIONS.map(a => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="fc-grid">
            <div className="fc-field">
              <label>{tr('Latitudine')}</label>
              <input
                type="number"
                step="any"
                value={latitude}
                onChange={e => setLatitude(e.target.value)}
                placeholder={tr('es. {v}', { v: '31.2304' })}
              />
            </div>
            <div className="fc-field">
              <label>{tr('Longitudine')}</label>
              <input
                type="number"
                step="any"
                value={longitude}
                onChange={e => setLongitude(e.target.value)}
                placeholder={tr('es. {v}', { v: '121.4737' })}
              />
            </div>
          </div>

          </section>

          <section className="pd-card fc-tiger">
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Note')}</h3>
          <div className="fc-field">
            <textarea
              aria-label={tr('Note')}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={4}
              placeholder={tr('Note aggiuntive...')}
            />
          </div>

          </section>
          </div>

          {/* Form actions */}
          <div className="fc-actions">
            <button type="button" className="pd-btn" onClick={() => navigate(-1)}>
              {tr('Annulla')}
            </button>
            <button type="submit" className="pd-btn pd-btn-primary" disabled={submitting}>
              {submitting ? tr('Salvataggio...') : isEdit ? tr('Aggiorna showroom') : tr('Crea showroom')}
            </button>
          </div>
        </form>
    </div>
  );
};

export default ShowroomForm;
