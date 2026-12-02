import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiService } from '../services/api';
import { OfferItem } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/OfferForm.css';
import '../styles/restyle/FormPages.css';
import { fmtNum } from '../utils/numberFormat';
import { ArticlePicker } from '../components/ArticlePicker';
import { tr } from '../i18n';
import { offerItemPriceType, PriceTypeSelect } from '../utils/priceTypes';

export const OfferItemForm: React.FC = () => {
  const navigate = useNavigate();
  const { offerId, itemId } = useParams<{ offerId: string; itemId?: string }>();
  const isEditMode = !!itemId;

  // Form
  const [formData, setFormData] = useState({
    serie: '',
    articolo: '',
    finitura: '',
    formato: '',
    spessore_mm: '',
    prezzo_unitario: '',
    unita_misura: '',
    quantita: '1',
    total_amount: 0,
    data: '',
    tipo_offerta: 'retail' as string, // same kinds of price as the invoice lines
    promozionale: false,
    numero_progetto: '',
    progetto_nome: '',
    fase_progetto: '',
    sviluppo_progetto: '',
    consegna_prevista: '',
    note: '',
    promo_name: '',
    promo_from: '',
    promo_to: '',
  });
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [article, setArticle] = useState<any | null>(null);

  // Supplier of the offer, for the price-list search
  useEffect(() => {
    if (!offerId) return;
    apiService.getOffer(offerId).then(r => { if (r.success && r.data) setCompanyId(r.data.company_id || null); }).catch(() => {});
  }, [offerId]);

  const pickArticle = (a: any | null) => {
    setArticle(a);
    if (!a) return;
    const extra = a.extra || {};
    const pick = (...keys: string[]) => { for (const k of keys) { const v = extra[k]; if (v != null && String(v).trim()) return String(v); } return ''; };
    setFormData(prev => ({
      ...prev,
      articolo: prev.articolo || [a.code, a.description].filter(Boolean).join(' · '),
      serie: prev.serie || pick('collezione', 'collection', 'serie', 'series'),
      finitura: prev.finitura || pick('finitura', 'finish'),
      formato: prev.formato || pick('formato', 'size', 'format'),
      spessore_mm: prev.spessore_mm || pick('spessore', 'thickness').replace(/[^0-9.,]/g, '').replace(',', '.'),
      unita_misura: prev.unita_misura || a.unit || '',
    }));
  };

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

  // Load item data in edit mode
  useEffect(() => {
    const loadItem = async () => {
      if (!isEditMode || !offerId || !itemId) return;
      try {
        setIsLoading(true);
        const offerRes = await apiService.getOffer(offerId);
        if (offerRes.success && offerRes.data) {
          const items: OfferItem[] = offerRes.data.items || [];
          const item = items.find(i => i.id === itemId);
          if (item) {
            setFormData({
              serie: item.serie || '',
              articolo: item.articolo || '',
              finitura: item.finitura || '',
              formato: item.formato || '',
              spessore_mm: item.spessore_mm != null ? String(item.spessore_mm) : '',
              prezzo_unitario: String(item.prezzo_unitario || ''),
              unita_misura: item.unita_misura || '',
              quantita: String(item.quantita || 1),
              total_amount: item.total_amount || 0,
              data: item.data ? new Date(item.data).toISOString().split('T')[0] : '',
              tipo_offerta: offerItemPriceType(item as any),
              promozionale: offerItemPriceType(item as any) === 'promozionale',
              numero_progetto: item.numero_progetto || '',
              progetto_nome: item.progetto_nome || '',
              fase_progetto: item.fase_progetto || '',
              sviluppo_progetto: item.sviluppo_progetto || '',
              consegna_prevista: item.consegna_prevista ? new Date(item.consegna_prevista).toISOString().split('T')[0] : '',
              note: item.note || '',
              promo_name: (item as any).promo_name || '',
              promo_from: (item as any).promo_from ? String((item as any).promo_from).slice(0, 10) : '',
              promo_to: (item as any).promo_to ? String((item as any).promo_to).slice(0, 10) : '',
            });
            setArticle((item as any).article || null);
          } else {
            setError(tr('Riga non trovata'));
          }
        } else {
          setError(tr('Offerta non trovata'));
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    };

    loadItem();
  }, [offerId, itemId, isEditMode]);

  // Auto-calculate total
  useEffect(() => {
    const price = Number(formData.prezzo_unitario) || 0;
    const qty = Number(formData.quantita) || 0;
    setFormData(prev => ({ ...prev, total_amount: price * qty }));
  }, [formData.prezzo_unitario, formData.quantita]);

  // Handle form changes
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  // Save
  const handleSave = async () => {
    if (!offerId) return;
    try {
      setIsLoading(true);
      setError(null);

      const itemData: any = {
        serie: formData.serie || undefined,
        articolo: formData.articolo || undefined,
        finitura: formData.finitura || undefined,
        formato: formData.formato || undefined,
        spessore_mm: formData.spessore_mm ? Number(formData.spessore_mm) : undefined,
        prezzo_unitario: Number(formData.prezzo_unitario || 0),
        unita_misura: formData.unita_misura || undefined,
        quantita: Number(formData.quantita || 0),
        total_amount: Number(formData.prezzo_unitario || 0) * Number(formData.quantita || 0),
        data: formData.data || undefined,
        tipo_offerta: formData.tipo_offerta || 'retail',
        promozionale: !!formData.promozionale,
        numero_progetto: formData.numero_progetto || undefined,
        progetto_nome: formData.progetto_nome || undefined,
        fase_progetto: formData.fase_progetto || undefined,
        sviluppo_progetto: formData.sviluppo_progetto || undefined,
        consegna_prevista: formData.consegna_prevista || undefined,
        note: formData.note || undefined,
        promo_name: formData.promozionale ? (formData.promo_name || '') : '',
        promo_from: formData.promozionale ? (formData.promo_from || '') : '',
        promo_to: formData.promozionale ? (formData.promo_to || '') : '',
        article_id: article?.id || '',
      };

      if (isEditMode && itemId) {
        const response = await apiService.updateOfferItem(offerId, itemId, itemData);
        if (response.success) {
          navigate(`/offers/${offerId}`);
        } else {
          setError(response.error || tr('Errore durante l\'aggiornamento della riga'));
        }
      } else {
        const response = await apiService.addOfferItem(offerId, itemData);
        if (response.success) {
          navigate(`/offers/${offerId}`);
        } else {
          setError(response.error || tr('Errore durante l\'aggiunta della riga'));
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
      <button className="pd-back" onClick={() => navigate(`/offers/${offerId}`)}>← {tr('Torna all\'offerta')}</button>

      <header className="pd-hero fp-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips"><span className="pd-chip pd-chip-soft">{tr('Riga offerta')}</span></div>
          <h1 className="pd-title">{isEditMode ? tr('Modifica riga') : tr('Nuova riga')}</h1>
          <p className="pd-subtitle">{tr('Articolo, prezzo, quantità e consegna della riga')}</p>
        </div>
      </header>

      {error && <div className="fp-alert fp-alert-error">{error}</div>}
      {success && <div className="fp-alert fp-alert-success">{success}</div>}

      <div className="fp-stack">
      <section className="pd-card" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Dettagli riga')}</h3>

        <ArticlePicker companyId={companyId} selected={article} onPick={pickArticle} disabled={isLoading} />

        {/* Row 1: Serie, Articolo, Finitura */}
        <div className="ofrf-form-grid">
          <div className="ofrf-form-group">
            <label>{tr('Serie')}</label>
            <input type="text" name="serie" value={formData.serie} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Articolo')}</label>
            <input type="text" name="articolo" value={formData.articolo} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Finitura')}</label>
            <input type="text" name="finitura" value={formData.finitura} onChange={handleChange} disabled={isLoading} />
          </div>
        </div>

        {/* Row 2: Formato, Spessore MM, U.M. */}
        <div className="ofrf-form-grid">
          <div className="ofrf-form-group">
            <label>{tr('Formato')}</label>
            <input type="text" name="formato" value={formData.formato} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Spessore mm')}</label>
            <input type="number" name="spessore_mm" value={formData.spessore_mm} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group">
            <label>{tr('U.M.')}</label>
            <input type="text" name="unita_misura" value={formData.unita_misura} onChange={handleChange} disabled={isLoading} />
          </div>
        </div>

      </section>

      <section className="pd-card" style={{ '--pd-accent': '#AF6047' } as React.CSSProperties}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>■</span>{tr('Prezzo e quantità')}</h3>
        {/* Row 3: Prezzo Unitario, Quantita, Total */}
        <div className="ofrf-form-grid">
          <div className="ofrf-form-group">
            <label>{tr('Prezzo Unitario')}</label>
            <input type="number" step="0.01" name="prezzo_unitario" value={formData.prezzo_unitario} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Quantità')}</label>
            <input type="number" name="quantita" value={formData.quantita} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group fp-total">
            <label>{tr('Totale')}</label>
            <input
              type="text"
              value={fmtNum(formData.total_amount, { minimumFractionDigits: 2 })}
              readOnly
              disabled
            />
          </div>
        </div>

        {/* Row 4: Data, Tipo di prezzo */}
        <div className="ofrf-form-grid">
          <div className="ofrf-form-group">
            <label>{tr('Data')}</label>
            <input type="date" name="data" value={formData.data} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group">
            <label>{tr('Tipo di prezzo')}</label>
            <PriceTypeSelect value={formData.tipo_offerta} disabled={isLoading}
              onChange={v => setFormData(prev => ({ ...prev, tipo_offerta: v, promozionale: v === 'promozionale' }))} />
          </div>
        </div>

        {formData.promozionale && (
          <div className="ofrf-form-grid">
            <div className="ofrf-form-group">
              <label>{tr('Nome promozione')}</label>
              <input type="text" name="promo_name" value={formData.promo_name} onChange={handleChange} disabled={isLoading} placeholder={tr('Es. Promo primavera')} />
            </div>
            <div className="ofrf-form-group">
              <label>{tr('Valida dal')}</label>
              <input type="date" name="promo_from" value={formData.promo_from} onChange={handleChange} disabled={isLoading} />
            </div>
            <div className="ofrf-form-group">
              <label>{tr('Al')}</label>
              <input type="date" name="promo_to" value={formData.promo_to} onChange={handleChange} disabled={isLoading} />
            </div>
          </div>
        )}

      </section>

      <section className="pd-card" style={{ '--pd-accent': '#937D64' } as React.CSSProperties}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>▲</span>{tr('Consegna e note')}</h3>
        {/* Row 5: Consegna Prevista */}
        <div className="ofrf-form-grid">
          <div className="ofrf-form-group">
            <label>{tr('Consegna Prevista')}</label>
            <input type="date" name="consegna_prevista" value={formData.consegna_prevista} onChange={handleChange} disabled={isLoading} />
          </div>
          <div className="ofrf-form-group" />
          <div className="ofrf-form-group" />
        </div>

        {/* Row 7: Note */}
        <div className="ofrf-form-group ofrf-form-full">
          <label>{tr('Note')}</label>
          <textarea name="note" value={formData.note} onChange={handleChange} placeholder={tr('Note su questa riga...')} disabled={isLoading} rows={3} />
        </div>
      </section>
      </div>

      {/* Actions */}
      <div className="fp-actions">
        <button className="pd-btn" onClick={() => navigate(`/offers/${offerId}`)} disabled={isLoading}>
          {tr('Annulla')}
        </button>
        <button className="pd-btn pd-btn-primary" onClick={handleSave} disabled={isLoading}>
          {isLoading ? tr('Salvataggio...') : isEditMode ? tr('Aggiorna riga') : tr('Aggiungi riga')}
        </button>
      </div>
    </div>
  );
};

export default OfferItemForm;
