import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { apiService } from '../services/api';
import { Opportunity, Client, Company } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/OpportunityForm.css';
import '../styles/restyle/FormPages.css';
import { tr } from '../i18n';

const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

export const OpportunityForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id?: string }>();
  const [searchParams] = useSearchParams();
  const isEditMode = !!id;

  // Lookups
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  // Form
  const [formData, setFormData] = useState({
    client_id: '',
    company_id: '',
    visit_id: '',
    report_id: '',
    title: '',
    description: '',
    status: 'open',
    estimated_value: '',
    currency: 'EUR',
    expected_close_date: '',
  });

  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);

  // UI
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(null), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

  useEffect(() => {
    if (error) {
      const t = setTimeout(() => setError(null), 6000);
      return () => clearTimeout(t);
    }
  }, [error]);

  // Load data on mount
  useEffect(() => {
    const loadData = async () => {
      try {
        setIsLoading(true);

        const [clientsRes, companiesRes] = await Promise.all([
          apiService.getClients(),
          apiService.getCompanies(),
        ]);

        if (clientsRes.success && clientsRes.data) setClients(clientsRes.data);
        if (companiesRes.success && companiesRes.data) setCompanies(companiesRes.data);

        // Pre-fill from URL params
        const clientIdFromUrl = searchParams.get('clientId');
        const companyIdFromUrl = searchParams.get('companyId');
        const visitIdFromUrl = searchParams.get('visitId');
        const reportIdFromUrl = searchParams.get('reportId');
        if (clientIdFromUrl) setFormData(prev => ({ ...prev, client_id: clientIdFromUrl }));
        if (companyIdFromUrl) setFormData(prev => ({ ...prev, company_id: companyIdFromUrl }));
        if (visitIdFromUrl) setFormData(prev => ({ ...prev, visit_id: visitIdFromUrl }));
        if (reportIdFromUrl) setFormData(prev => ({ ...prev, report_id: reportIdFromUrl }));

        // Edit mode: load existing opportunity
        if (isEditMode && id) {
          const oppRes = await apiService.getOpportunityById(id);
          if (oppRes.success && oppRes.data) {
            const existing = oppRes.data;
            setOpportunity(existing);
            setFormData({
              client_id: existing.client_id || '',
              company_id: existing.company_id || '',
              visit_id: existing.visit_id || '',
              report_id: existing.report_id || '',
              title: existing.title || '',
              description: existing.description || '',
              status: existing.status || 'open',
              estimated_value: existing.estimated_value != null ? String(existing.estimated_value) : '',
              currency: existing.currency || 'EUR',
              expected_close_date: existing.expected_close_date ? new Date(existing.expected_close_date).toISOString().split('T')[0] : '',
            });
          } else {
            setError(tr('Opportunità non trovata'));
          }
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    };

    loadData();
  }, [id, isEditMode, searchParams]);

  // Handle form changes
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  // Save
  const handleSave = async () => {
    try {
      setIsLoading(true);
      setError(null);

      if (!formData.title.trim()) {
        setError(tr('Compila il campo obbligatorio: Titolo'));
        return;
      }
      if (!formData.client_id) {
        setError(tr('Seleziona un cliente'));
        return;
      }
      if (!formData.company_id) {
        setError(tr('Seleziona un fornitore'));
        return;
      }

      const oppData: any = {
        client_id: formData.client_id,
        company_id: formData.company_id,
        visit_id: formData.visit_id || undefined,
        report_id: formData.report_id || undefined,
        title: formData.title.trim(),
        description: formData.description || undefined,
        status: formData.status,
        estimated_value: formData.estimated_value ? parseFloat(formData.estimated_value) : undefined,
        currency: formData.currency || undefined,
        expected_close_date: formData.expected_close_date || undefined,
      };

      if (isEditMode && opportunity) {
        const response = await apiService.updateOpportunity(opportunity.id, oppData);
        if (response.success) {
          navigate(`/opportunities/${opportunity.id}`);
        } else {
          setError(response.error || tr('Errore durante l\'aggiornamento dell\'opportunità'));
        }
      } else {
        const response = await apiService.createOpportunity(oppData);
        if (response.success && response.data) {
          navigate(`/opportunities/${response.data.id}`);
        } else {
          setError(response.error || tr('Errore durante la creazione dell\'opportunità'));
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="pd-page fp-page oppf-page">
      <button className="pd-back" onClick={() => navigate(isEditMode && id ? `/opportunities/${id}` : '/opportunities')}>← {tr('Indietro')}</button>

      <header className="pd-hero fp-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips"><span className="pd-chip pd-chip-soft">{tr('Opportunità')}</span></div>
          <h1 className="pd-title">{isEditMode ? tr('Modifica opportunità') : tr('Nuova opportunità')}</h1>
          <p className="pd-subtitle">{tr('Cliente, fornitore, stato e valore stimato')}</p>
        </div>
      </header>

      {error && <div className="fp-alert fp-alert-error">{error}</div>}
      {success && <div className="fp-alert fp-alert-success">{success}</div>}

      <div className="fp-stack">
      <section className="pd-card" style={accent('#6F303A')}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Dettagli opportunità')}</h3>

        <div className="oppf-form-group" style={{ marginBottom: '0.75rem' }}>
          <label>{tr('Titolo *')}</label>
          <input type="text" name="title" value={formData.title} onChange={handleChange} placeholder={tr('Titolo dell\'opportunità...')} disabled={isLoading} />
        </div>

        <div className="oppf-form-row">
          <div className="oppf-form-group">
            <label>{tr('Cliente *')}</label>
            <select name="client_id" value={formData.client_id} onChange={handleChange} disabled={isLoading}>
              <option value="">{tr('-- Seleziona cliente --')}</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="oppf-form-group">
            <label>{tr('Fornitore *')}</label>
            <select name="company_id" value={formData.company_id} onChange={handleChange} disabled={isLoading}>
              <option value="">{tr('-- Seleziona fornitore --')}</option>
              {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </div>

      </section>

      <section className="pd-card" style={accent('#AF6047')}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>▲</span>{tr('Stato e valore')}</h3>
        <div className="oppf-form-row">
          <div className="oppf-form-group">
            <label>{tr('Stato')}</label>
            <select name="status" value={formData.status} onChange={handleChange} disabled={isLoading}>
              <option value="open">{tr('Aperta')}</option>
              <option value="in_progress">{tr('In corso')}</option>
              <option value="qualified">{tr('Qualificata')}</option>
              <option value="negotiation">{tr('In trattativa')}</option>
              <option value="closed_won">{tr('Chiusa vinta')}</option>
              <option value="closed_lost">{tr('Chiusa persa')}</option>
            </select>
          </div>
          <div className="oppf-form-group">
            <label>{tr('Data di chiusura prevista')}</label>
            <input type="date" name="expected_close_date" value={formData.expected_close_date} onChange={handleChange} disabled={isLoading} />
          </div>
        </div>

        <div className="oppf-form-row">
          <div className="oppf-form-group">
            <label>{tr('Valore stimato')}</label>
            <input type="number" name="estimated_value" value={formData.estimated_value} onChange={handleChange} placeholder="0.00" step="0.01" disabled={isLoading} />
          </div>
          <div className="oppf-form-group">
            <label>{tr('Valuta')}</label>
            <input type="text" name="currency" value={formData.currency} onChange={handleChange} placeholder="EUR" disabled={isLoading} />
          </div>
        </div>

      </section>

      <section className="pd-card" style={accent('#937D64')}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Descrizione e collegamenti')}</h3>
        {formData.visit_id && (
          <>
            <div className="oppf-form-group" style={{ marginBottom: '0.75rem' }}>
              <label>{tr('Incontro collegato')}</label>
              <div style={{ fontSize: '0.875rem', padding: '0.25rem 0' }}>
                <Link to={`/visits/${formData.visit_id}`} style={{ color: '#8E4A36', fontWeight: 600, textDecoration: 'none' }}>
                  {tr('Vedi incontro #{id}...', { id: formData.visit_id.substring(0, 8) })}
                </Link>
              </div>
            </div>
          </>
        )}

        <div className="oppf-form-group">
          <label>{tr('Descrizione')}</label>
          <textarea name="description" value={formData.description} onChange={handleChange} placeholder={tr('Altri dettagli su questa opportunità...')} disabled={isLoading} rows={4} />
        </div>
      </section>
      </div>

      {/* Actions */}
      <div className="fp-actions">
        <button className="pd-btn" onClick={() => navigate(isEditMode && id ? `/opportunities/${id}` : '/opportunities')} disabled={isLoading}>
          {tr('Annulla')}
        </button>
        <button className="pd-btn pd-btn-primary" onClick={handleSave} disabled={isLoading}>
          {isLoading ? tr('Salvataggio...') : isEditMode ? tr('Aggiorna opportunità') : tr('Crea opportunità')}
        </button>
      </div>
    </div>
  );
};

export default OpportunityForm;
