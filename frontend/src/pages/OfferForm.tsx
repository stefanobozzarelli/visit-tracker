import { ProjectPicker } from '../components/ProjectPicker';
import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiService } from '../services/api';
import { Offer, Client, Company, Visit, Project } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/OfferForm.css';
import '../styles/restyle/FormPages.css';
import { ArticlePicker } from '../components/ArticlePicker';
import { fmtNum } from '../utils/numberFormat';
import { tr } from '../i18n';
import { PriceTypeSelect } from '../utils/priceTypes';

/** A line typed in the new-offer form, saved as an offer item when the offer is created. */
type DraftItem = {
  key: number; article: any | null; articolo: string; serie: string; finitura: string; formato: string;
  spessore_mm: string; unita_misura: string; prezzo_unitario: string; quantita: string; tipo_offerta: string;
};
let draftKey = 0;
const emptyItem = (): DraftItem => ({
  key: ++draftKey, article: null, articolo: '', serie: '', finitura: '', formato: '', spessore_mm: '',
  unita_misura: '', prezzo_unitario: '', quantita: '1', tipo_offerta: 'retail',
});
const isFilled = (i: DraftItem) => !!(i.article || i.articolo.trim() || i.serie.trim() || Number(i.prezzo_unitario));

const P = '#6F303A';      // Tibetan Red
const SPICE = '#AF6047';  // Spice Route
const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

export const OfferForm: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id?: string }>();
  const [searchParams] = useSearchParams();
  const isEditMode = !!id;

  // Lookups
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [companyVisits, setCompanyVisits] = useState<any[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  // Form
  const [formData, setFormData] = useState({
    client_id: '',
    company_id: '',
    project_id: '',
    offer_date: new Date().toISOString().split('T')[0],
    valid_until: '',
    status: 'draft',
    currency: 'EUR',
    visit_id: '',
    company_visit_id: '',
    notes: '',
    title: '',
    show_total: 'auto', // auto | yes | no
  });

  const [offer, setOffer] = useState<Offer | null>(null);
  // Article lines of a new offer: shown from the start, searched in the chosen supplier's price list
  const [items, setItems] = useState<DraftItem[]>(() => [emptyItem()]);
  const setItem = (key: number, patch: Partial<DraftItem>) => setItems(list => list.map(i => (i.key === key ? { ...i, ...patch } : i)));
  const pickArticle = (key: number, a: any | null) => setItems(list => list.map(i => {
    if (i.key !== key) return i;
    if (!a) return { ...i, article: null };
    const extra = a.extra || {};
    const pick = (...keys: string[]) => { for (const k of keys) { const v = extra[k]; if (v != null && String(v).trim()) return String(v); } return ''; };
    return {
      ...i, article: a,
      articolo: i.articolo || [a.code, a.description].filter(Boolean).join(' · '),
      serie: i.serie || pick('collezione', 'collection', 'serie', 'series'),
      finitura: i.finitura || pick('finitura', 'finish'),
      formato: i.formato || pick('formato', 'size', 'format'),
      spessore_mm: i.spessore_mm || pick('spessore', 'thickness').replace(/[^0-9.,]/g, '').replace(',', '.'),
      unita_misura: i.unita_misura || a.unit || '',
    };
  }));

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

        // Load lookups in parallel
        const [clientsRes, companiesRes, visitsRes, companyVisitsRes, projectsRes] = await Promise.all([
          apiService.getClients(),
          apiService.getCompanies(),
          apiService.getVisits(),
          apiService.getCompanyVisits(),
          apiService.getProjects(),
        ]);

        if (clientsRes.success && clientsRes.data) setClients(clientsRes.data);
        if (companiesRes.success && companiesRes.data) setCompanies(companiesRes.data);
        if (visitsRes.success && visitsRes.data) setVisits(Array.isArray(visitsRes.data) ? visitsRes.data : []);
        if (companyVisitsRes.success && companyVisitsRes.data) setCompanyVisits(Array.isArray(companyVisitsRes.data) ? companyVisitsRes.data : []);
        if (projectsRes.success && projectsRes.data) setProjects(Array.isArray(projectsRes.data) ? projectsRes.data : []);

        // Pre-fill from URL params
        const clientIdFromUrl = searchParams.get('clientId');
        const companyIdFromUrl = searchParams.get('companyId');
        const visitIdFromUrl = searchParams.get('visitId');
        const projectIdFromUrl = searchParams.get('projectId');
        const companyVisitIdFromUrl = searchParams.get('companyVisitId');
        if (clientIdFromUrl) setFormData(prev => ({ ...prev, client_id: clientIdFromUrl }));
        if (companyIdFromUrl) setFormData(prev => ({ ...prev, company_id: companyIdFromUrl }));
        if (visitIdFromUrl) setFormData(prev => ({ ...prev, visit_id: visitIdFromUrl }));
        if (projectIdFromUrl) {
          // Auto-fill client & supplier from the linked project
          const projList = (projectsRes.success && projectsRes.data) ? projectsRes.data : [];
          const proj = projList.find((p: Project) => p.id === projectIdFromUrl);
          setFormData(prev => ({
            ...prev,
            project_id: projectIdFromUrl,
            client_id: proj?.client_id || prev.client_id,
            company_id: proj?.supplier_id || prev.company_id,
          }));
        }
        if (companyVisitIdFromUrl) setFormData(prev => ({ ...prev, company_visit_id: companyVisitIdFromUrl }));
        // Start from a supplier's general conditions (e.g. Cersaie 2027): copied into the notes
        const conditionsIdFromUrl = searchParams.get('conditionsId');
        if (conditionsIdFromUrl && !isEditMode) {
          try {
            const g = await apiService.getGeneralCondition(conditionsIdFromUrl);
            if (g.success && g.data) {
              const text = `Condizioni generali ${g.data.title}${g.data.content ? `:\n${g.data.content}` : ''}`;
              setFormData(prev => ({ ...prev, company_id: prev.company_id || g.data.company_id, notes: !prev.notes ? text : prev.notes.includes(text) ? prev.notes : `${prev.notes}\n\n${text}` }));
            }
          } catch { /* conditions not available: start from an empty offer */ }
        }

        // Edit mode: load existing offer
        if (isEditMode && id) {
          const offerRes = await apiService.getOffer(id);
          if (offerRes.success && offerRes.data) {
            const existing = offerRes.data;
            setOffer(existing);
            setFormData({
              client_id: existing.client_id || '',
              company_id: existing.company_id || '',
              project_id: existing.project_id || '',
              offer_date: existing.offer_date ? new Date(existing.offer_date).toISOString().split('T')[0] : '',
              valid_until: existing.valid_until ? new Date(existing.valid_until).toISOString().split('T')[0] : '',
              status: existing.status || 'draft',
              currency: existing.currency || 'EUR',
              visit_id: existing.visit_id || '',
              company_visit_id: existing.company_visit_id || '',
              notes: existing.notes || '',
              title: existing.title || '',
              show_total: existing.show_total === true ? 'yes' : existing.show_total === false ? 'no' : 'auto',
            });
          } else {
            setError(tr('Offerta non trovata'));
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
    // When a project is selected, auto-fill client & supplier from that project
    if (name === 'project_id') {
      const proj = projects.find(p => p.id === value);
      setFormData(prev => ({
        ...prev,
        project_id: value,
        client_id: proj?.client_id || prev.client_id,
        company_id: proj?.supplier_id || prev.company_id,
      }));
      return;
    }
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  // Save
  const handleSave = async () => {
    try {
      setIsLoading(true);
      setError(null);

      if (!formData.offer_date) {
        setError(tr('Compila il campo obbligatorio: Data offerta'));
        return;
      }

      const offerData: any = {
        client_id: formData.client_id || undefined,
        company_id: formData.company_id || undefined,
        project_id: formData.project_id || undefined,
        offer_date: formData.offer_date,
        valid_until: formData.valid_until || undefined,
        status: formData.status,
        currency: formData.currency || undefined,
        visit_id: formData.visit_id || undefined,
        company_visit_id: formData.company_visit_id || undefined,
        notes: formData.notes || undefined,
        title: formData.title.trim() || null,
        show_total: formData.show_total === 'yes' ? true : formData.show_total === 'no' ? false : null,
      };

      if (isEditMode && offer) {
        const response = await apiService.updateOffer(offer.id, offerData);
        if (response.success) {
          navigate(`/offers/${offer.id}`);
        } else {
          setError(response.error || tr('Errore durante l\'aggiornamento dell\'offerta'));
        }
      } else {
        const response = await apiService.createOffer(offerData);
        if (response.success && response.data) {
          const newId = response.data.id;
          const lines = items.filter(isFilled);
          for (const i of lines) {
            const qty = Number(i.quantita || 0), price = Number(i.prezzo_unitario || 0);
            // A line that cannot be saved is simply missing from the offer, where it can be added again
            await apiService.addOfferItem(newId, {
              serie: i.serie || undefined, articolo: i.articolo || undefined, finitura: i.finitura || undefined,
              formato: i.formato || undefined, spessore_mm: i.spessore_mm ? Number(i.spessore_mm) : undefined,
              unita_misura: i.unita_misura || undefined, prezzo_unitario: price, quantita: qty, total_amount: price * qty,
              tipo_offerta: i.tipo_offerta, promozionale: i.tipo_offerta === 'promozionale', article_id: i.article?.id || '',
            }).catch(() => null);
          }
          navigate(`/offers/${newId}`);
        } else {
          setError(response.error || tr('Errore durante la creazione dell\'offerta'));
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="pd-page fp-page ofrf-page">
      <button className="pd-back" onClick={() => navigate(isEditMode && id ? `/offers/${id}` : '/offers')}>← {tr('Indietro')}</button>

      <header className="pd-hero fp-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips"><span className="pd-chip pd-chip-soft">{tr('Offerta')}</span></div>
          <h1 className="pd-title">{isEditMode ? tr('Modifica offerta') : tr('Nuova offerta')}</h1>
          <p className="pd-subtitle">{isEditMode ? tr('Aggiorna i dati dell\'offerta') : tr('Cliente, fornitore, collegamenti e articoli dell\'offerta')}</p>
        </div>
      </header>

      {error && <div className="fp-alert fp-alert-error">{error}</div>}
      {success && <div className="fp-alert fp-alert-success">{success}</div>}

      <div className="fp-stack">
      {/* Form card */}
      <section className="pd-card" style={accent(P)}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Dettagli offerta')}</h3>

        <div className="ofrf-form-group">
          <label>{tr('Titolo')}</label>
          <input type="text" name="title" value={formData.title} onChange={handleChange} maxLength={200}
            placeholder={tr('Es. Heritage range, prezzo speciale')} disabled={isLoading} />
        </div>

        <div className="ofrf-form-row">
          <div className="ofrf-form-group">
            <label>{tr('Cliente')}</label>
            <select name="client_id" value={formData.client_id} onChange={handleChange} disabled={isLoading}>
              <option value="">{tr('-- Seleziona cliente --')}</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Fornitore')}</label>
            <select name="company_id" value={formData.company_id} onChange={handleChange} disabled={isLoading}>
              <option value="">{tr('-- Seleziona fornitore --')}</option>
              {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </div>

        <div className="ofrf-form-row">
          <div className="ofrf-form-group">
            <label>{tr('Data offerta *')}</label>
            <input type="date" name="offer_date" value={formData.offer_date} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Valida fino al')}</label>
            <input type="date" name="valid_until" value={formData.valid_until} onChange={handleChange} disabled={isLoading} />
          </div>
        </div>

        <div className="ofrf-form-row">
          <div className="ofrf-form-group">
            <label>{tr('Stato')}</label>
            <select name="status" value={formData.status} onChange={handleChange} disabled={isLoading}>
              <option value="draft">{tr('Bozza')}</option>
              <option value="sent">{tr('Inviata')}</option>
              <option value="accepted">{tr('Accettata')}</option>
              <option value="rejected">{tr('Rifiutata')}</option>
              <option value="expired">{tr('Scaduta')}</option>
            </select>
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Valuta')}</label>
            <input type="text" name="currency" value={formData.currency} onChange={handleChange} placeholder="EUR" disabled={isLoading} />
          </div>
        </div>

        <div className="ofrf-form-row">
          <div className="ofrf-form-group">
            <label>{tr('Importo totale')}</label>
            <select name="show_total" value={formData.show_total} onChange={handleChange} disabled={isLoading}>
              <option value="auto">{tr('Automatico (solo se ci sono quantità)')}</option>
              <option value="yes">{tr('Mostra')}</option>
              <option value="no">{tr('Nascondi')}</option>
            </select>
          </div>
          <div className="ofrf-form-group" />
        </div>

        <h4 className="fp-subtitle">{tr('Collegamenti')}</h4>

        <div className="ofrf-form-group">
          <label>{tr('Progetto (facoltativo)')}</label>
          <ProjectPicker
            name="project_id"
            value={formData.project_id}
            onChange={id => handleChange({ target: { name: 'project_id', value: id } } as React.ChangeEvent<HTMLSelectElement>)}
            disabled={isLoading}
            emptyLabel={tr('-- Nessun progetto --')}
            options={projects
              .filter(p => !formData.client_id || p.client_id === formData.client_id || !p.client_id)
              .map(p => ({
                id: p.id,
                label: `#${p.project_number}${p.project_code ? ` (${p.project_code})` : ''} - ${p.project_name || tr('Senza titolo')} | ${p.client?.name || '-'} | ${p.supplier?.name || '-'} | ${p.registration_date ? new Date(p.registration_date).toLocaleDateString('it-IT') : '-'}`,
                search: `${p.architect_designer || ''} ${p.developer || ''} ${p.country || ''}`,
              }))}
          />
          {formData.client_id && (
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)', marginTop: '0.25rem' }}>
              {tr('Mostra i progetti del cliente selezionato. Togli il cliente per vederli tutti.')}
            </div>
          )}
        </div>

        <div className="ofrf-form-row">
          <div className="ofrf-form-group">
            <label>{tr('Collega a un incontro con il cliente (facoltativo)')}</label>
            <select name="visit_id" value={formData.visit_id} onChange={handleChange} disabled={isLoading}>
              <option value="">{tr('-- Nessuno --')}</option>
              {visits
                .filter(v => !formData.client_id || v.client_id === formData.client_id)
                .map(v => (
                  <option key={v.id} value={v.id}>
                    {new Date(v.visit_date).toLocaleDateString('it-IT')} - {v.client?.name || '-'}
                  </option>
                ))}
            </select>
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Collega a un incontro con il fornitore (facoltativo)')}</label>
            <select name="company_visit_id" value={formData.company_visit_id} onChange={handleChange} disabled={isLoading}>
              <option value="">{tr('-- Nessuno --')}</option>
              {companyVisits.map(cv => (
                <option key={cv.id} value={cv.id}>
                  {cv.date ? new Date(cv.date).toLocaleDateString('it-IT') : '-'} - {cv.company?.name || '-'}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="ofrf-form-group" style={{ marginTop: '0.5rem' }}>
          <label>{tr('Note')}</label>
          <textarea name="notes" value={formData.notes} onChange={handleChange} placeholder={tr('Note aggiuntive...')} disabled={isLoading} rows={3} />
        </div>
      </section>

      {!isEditMode && (
        <section className="pd-card" style={accent(SPICE)}>
          <div className="fp-card-head-row">
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>■</span>{tr('Articoli')}</h3>
            <span className="fp-hint">
              {formData.company_id ? tr('Cerca nel listino del fornitore scelto, oppure scrivi l\'articolo a mano.') : tr('Scegli il fornitore per cercare nel suo listino; puoi anche scrivere l\'articolo a mano.')}
            </span>
          </div>
          {items.map((i, n) => (
            <div key={i.key} className="fp-item-row">
              <div className="fp-item-row-head">
                <strong>{tr('Riga {n}', { n: n + 1 })}</strong>
                {items.length > 1 && (
                  <button type="button" className="fp-link-btn" onClick={() => setItems(list => list.filter(x => x.key !== i.key))} disabled={isLoading}>{tr('Togli riga')}</button>
                )}
              </div>
              <ArticlePicker companyId={formData.company_id || null} selected={i.article} onPick={a => pickArticle(i.key, a)} disabled={isLoading} />
              <div className="ofrf-form-grid">
                <div className="ofrf-form-group"><label>{tr('Serie')}</label><input value={i.serie} onChange={e => setItem(i.key, { serie: e.target.value })} disabled={isLoading} /></div>
                <div className="ofrf-form-group"><label>{tr('Articolo')}</label><input value={i.articolo} onChange={e => setItem(i.key, { articolo: e.target.value })} disabled={isLoading} /></div>
                <div className="ofrf-form-group"><label>{tr('Finitura')}</label><input value={i.finitura} onChange={e => setItem(i.key, { finitura: e.target.value })} disabled={isLoading} /></div>
              </div>
              <div className="ofrf-form-grid">
                <div className="ofrf-form-group"><label>{tr('Formato')}</label><input value={i.formato} onChange={e => setItem(i.key, { formato: e.target.value })} disabled={isLoading} /></div>
                <div className="ofrf-form-group"><label>{tr('Spessore mm')}</label><input type="number" value={i.spessore_mm} onChange={e => setItem(i.key, { spessore_mm: e.target.value })} disabled={isLoading} /></div>
                <div className="ofrf-form-group"><label>{tr('Tipo di prezzo')}</label>
                  <PriceTypeSelect value={i.tipo_offerta} onChange={v => setItem(i.key, { tipo_offerta: v })} disabled={isLoading} />
                </div>
              </div>
              <div className="ofrf-form-grid">
                <div className="ofrf-form-group"><label>{tr('Prezzo unitario')}</label><input type="number" step="0.01" value={i.prezzo_unitario} onChange={e => setItem(i.key, { prezzo_unitario: e.target.value })} disabled={isLoading} /></div>
                <div className="ofrf-form-group"><label>{tr('Quantità')} {i.unita_misura ? `(${i.unita_misura})` : ''}</label><input type="number" value={i.quantita} onChange={e => setItem(i.key, { quantita: e.target.value })} disabled={isLoading} /></div>
                <div className="ofrf-form-group fp-total"><label>{tr('Totale')}</label>
                  <input type="text" readOnly disabled value={fmtNum((Number(i.prezzo_unitario) || 0) * (Number(i.quantita) || 0), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
                </div>
              </div>
            </div>
          ))}
          <button type="button" className="pd-btn pd-btn-sm" onClick={() => setItems(list => [...list, emptyItem()])} disabled={isLoading}>
            {tr('+ Aggiungi articolo')}
          </button>
          <p className="fp-hint" style={{ marginTop: '0.6rem' }}>
            {tr('Le righe vuote non vengono salvate. Promozioni, consegna e note della riga si aggiungono dall\'offerta dopo il salvataggio.')}
          </p>
        </section>
      )}
      </div>

      {/* Actions */}
      <div className="fp-actions">
        <button className="pd-btn" onClick={() => navigate(isEditMode && id ? `/offers/${id}` : '/offers')} disabled={isLoading}>
          {tr('Annulla')}
        </button>
        <button className="pd-btn pd-btn-primary" onClick={handleSave} disabled={isLoading}>
          {isLoading ? tr('Salvataggio...') : isEditMode ? tr('Aggiorna offerta') : tr('Crea offerta')}
        </button>
      </div>
    </div>
  );
};

export default OfferForm;
