import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Offer, OfferItem, OfferAttachment, OfferStatus } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/ProjectDetail.css';
import '../styles/Offers.css';
import { fmtNum } from '../utils/numberFormat';
import { LifecycleBadge } from '../utils/articleLifecycle';
import { ChangeHistory } from '../components/ChangeHistory';
import { OfferVersionsPanel } from '../components/OfferVersionsPanel';
import { tr } from '../i18n';
import { offerItemPriceType, PriceTypeBadge } from '../utils/priceTypes';
import { offerShowsTotal } from '../utils/offerTotal';

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');
const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

const STATUS_CONFIG: Record<OfferStatus, { label: string; color: string }> = {
  draft:    { label: 'Bozza',    color: '#b0b0b0' },
  sent:     { label: 'Inviata',  color: '#6F303A' },
  accepted: { label: 'Accettata', color: '#8A8A45' },
  rejected: { label: 'Rifiutata', color: '#AF6047' },
  expired:  { label: 'Scaduta',  color: '#8B7D6E' },
};

const STATUS_CLASS: Record<string, string> = { sent: 'pause', accepted: 'ok', rejected: 'stop', expired: 'done' };

const P = '#6F303A';      // Tibetan Red
const SPICE = '#AF6047';  // Spice Route
const SUDAN = '#A46F37';  // Sudan Brown
const TIGER = '#937D64';  // Tiger's Eye
const PALM = '#B0AF6A';   // Palm
const AQUA = '#94CCCF';   // Aqua Splash

export const OfferDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';

  const [offer, setOffer] = useState<Offer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [exporting, setExporting] = useState(false);

  // Attachment upload
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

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

  useEffect(() => { loadOffer(); }, [id]);

  const loadOffer = async () => {
    if (!id) return;
    try {
      setLoading(true);
      const r = await apiService.getOffer(id);
      if (r.success && r.data) {
        setOffer(r.data);
      } else {
        setError(tr('Offerta non trovata'));
      }
    } catch {
      setError(tr('Errore nel caricamento dell\'offerta'));
    } finally {
      setLoading(false);
    }
  };

  // Delete offer
  const handleDelete = async () => {
    if (!id) return;
    if (!window.confirm(tr('Eliminare questa offerta? L\'operazione non si può annullare.'))) return;
    try {
      await apiService.deleteOffer(id);
      navigate('/offers');
    } catch {
      setError(tr('Errore durante l\'eliminazione dell\'offerta'));
    }
  };

  // Delete item
  const handleDeleteItem = async (itemId: string) => {
    if (!id) return;
    if (!window.confirm(tr('Eliminare questa riga?'))) return;
    try {
      await apiService.deleteOfferItem(id, itemId);
      setSuccess(tr('Riga eliminata'));
      await loadOffer();
    } catch {
      setError(tr('Errore durante l\'eliminazione della riga'));
    }
  };

  // Offer-level attachments
  const handleUploadAttachment = async (files: FileList | null) => {
    if (!id || !files || files.length === 0) return;
    setUploadingAttachment(true);
    try {
      for (let i = 0; i < files.length; i++) {
        await apiService.uploadOfferAttachment(id, files[i]);
      }
      setSuccess(files.length > 1 ? tr('{n} file caricati', { n: files.length }) : tr('{n} file caricato', { n: files.length }));
      await loadOffer();
    } catch {
      setError(tr('Errore durante il caricamento del file'));
    } finally {
      setUploadingAttachment(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadAttachment = async (attachmentId: string) => {
    if (!id) return;
    try {
      const res = await apiService.downloadOfferAttachment(id, attachmentId);
      if (res.success && res.data?.url) {
        window.open(res.data.url, '_blank');
      }
    } catch {
      setError(tr('Errore durante il download del file'));
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!id) return;
    if (!window.confirm(tr('Eliminare questo allegato?'))) return;
    try {
      await apiService.deleteOfferAttachment(id, attachmentId);
      setSuccess(tr('Allegato eliminato'));
      await loadOffer();
    } catch {
      setError(tr('Errore durante l\'eliminazione dell\'allegato'));
    }
  };

  // Show / hide the total amount (chosen by hand; "automatic" is set from the edit form)
  const [savingTotal, setSavingTotal] = useState(false);
  const toggleShowTotal = async () => {
    if (!id || !offer) return;
    setSavingTotal(true);
    try {
      const r = await apiService.updateOffer(id, { show_total: !offerShowsTotal(offer) });
      if (r.success && r.data) setOffer(r.data);
    } catch {
      setError(tr('Errore durante il salvataggio'));
    } finally {
      setSavingTotal(false);
    }
  };

  // Export
  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const blob = format === 'pdf'
        ? await apiService.exportOffersPdf({ offer_id: id })
        : await apiService.exportOffersExcel({ offer_id: id });
      downloadBlob(blob, `offer-${id?.substring(0, 8)}-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
      setError(tr('Errore durante l\'esportazione'));
    } finally {
      setExporting(false);
    }
  };

  // Render
  if (loading) return <div className="pd-page od-page"><p className="pd-empty">{tr('Caricamento...')}</p></div>;
  if (!offer) return <div className="pd-page od-page"><p className="pd-empty">{tr('Offerta non trovata')}</p></div>;

  const statusCfg = STATUS_CONFIG[offer.status] || STATUS_CONFIG.draft;
  const items = offer.items || [];
  const attachments = offer.attachments || [];
  const showTotal = offerShowsTotal(offer);
  const hasDelivery = items.some(i => !!i.consegna_prevista);
  const totalAuto = offer.show_total !== true && offer.show_total !== false;
  const totalLabel = `${offer.currency || '€'} ${fmtNum(offer.total_amount || 0, { minimumFractionDigits: 2 })}`;
  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="pd-page od-page">
      <button className="pd-back" onClick={() => navigate('/offers')}>← {tr('Torna alle offerte')}</button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Offerta')}</span>
            <span className={`pd-status ${STATUS_CLASS[offer.status] || ''}`}><i />{tr(statusCfg.label)}</span>
            {offer.offer_date && <span className="pd-chip">{formatDate(offer.offer_date)}</span>}
            <span className="pd-chip pd-chip-soft">{offer.currency || 'EUR'}</span>
          </div>
          <h1 className="pd-title">{offer.client?.name || tr('Dettagli offerta')}</h1>
          {offer.title && <p className="od-hero-title">{offer.title}</p>}
          <p className="pd-subtitle">
            {[offer.company?.name, offer.project?.project_name].filter(Boolean).join(' · ') || tr('Dettagli offerta')}
          </p>
        </div>
        <div className="od-hero-actions">
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
          <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/offers/${id}/edit`)}>{tr('Modifica')}</button>
          {isAdmin && <button className="pd-btn pd-btn-sm od-btn-danger" onClick={handleDelete}>{tr('Elimina')}</button>}
        </div>
      </header>

      {/* Alerts */}
      {error && <div className="off-alert off-alert-error">{error}</div>}
      {success && <div className="off-alert off-alert-success">{success}</div>}

      {/* Key figures */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent(P)}>
          <span>{tr('Importo totale')}</span>
          <strong>{showTotal ? totalLabel : <span className="od-total-off">{tr('Non mostrato')}</span>}</strong>
        </div>
        <div className="pd-kpi" style={accent(SPICE)}>
          <span>{tr('Righe')}</span>
          <strong>{items.length}</strong>
        </div>
        <div className="pd-kpi" style={accent(SUDAN)}>
          <span>{tr('Data offerta')}</span>
          <strong>{offer.offer_date ? formatDate(offer.offer_date) : '-'}</strong>
        </div>
        <div className="pd-kpi" style={accent(AQUA)}>
          <span>{tr('Valida fino al')}</span>
          <strong>{offer.valid_until ? formatDate(offer.valid_until) : '-'}</strong>
        </div>
      </div>

      {/* Info cards */}
      <div className="pd-grid">
        <section className="pd-card" style={accent(SPICE)}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>●</span>{tr('Parti coinvolte')}</h3>
          <div className="pd-fields">
            <div className="pd-field">
              <span className="pd-field-label">{tr('Cliente')}</span>
              <span className="pd-field-value">
                {offer.client ? (
                  <button type="button" className="off-link od-link" onClick={() => navigate(`/contacts/${offer.client_id}`)}>
                    {offer.client.name}
                  </button>
                ) : offer.client_id || '-'}
              </span>
            </div>
            <div className="pd-field">
              <span className="pd-field-label">{tr('Fornitore')}</span>
              <span className={`pd-field-value${offer.company?.name ? '' : ' empty'}`}>{offer.company?.name || '—'}</span>
            </div>
            <div className="pd-field">
              <span className="pd-field-label">{tr('Progetto')}</span>
              <span className={`pd-field-value${offer.project_id ? '' : ' empty'}`}>
                {offer.project_id ? (
                  <button type="button" className="off-link od-link" onClick={() => navigate(`/projects/${offer.project_id}`)}>
                    {offer.project?.project_name || tr('Progetto #{id}', { id: offer.project_id.substring(0, 8) })}
                  </button>
                ) : '—'}
              </span>
            </div>
          </div>
        </section>

        <section className="pd-card" style={accent(TIGER)}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Informazioni offerta')}</h3>
          <div className="pd-fields">
            <div className="pd-field od-field-wide">
              <span className="pd-field-label">{tr('Titolo')}</span>
              <span className={`pd-field-value${offer.title ? '' : ' empty'}`} style={offer.title ? { fontWeight: 600 } : undefined}>{offer.title || '—'}</span>
            </div>
            <div className="pd-field">
              <span className="pd-field-label">{tr('Data offerta')}</span>
              <span className="pd-field-value">{formatDate(offer.offer_date)}</span>
            </div>
            <div className="pd-field">
              <span className="pd-field-label">{tr('Valida fino al')}</span>
              <span className={`pd-field-value${offer.valid_until ? '' : ' empty'}`}>{offer.valid_until ? formatDate(offer.valid_until) : '—'}</span>
            </div>
            <div className="pd-field">
              <span className="pd-field-label">{tr('Stato')}</span>
              <span className="pd-field-value">
                <span className={`pd-status ${STATUS_CLASS[offer.status] || ''}`}><i />{tr(statusCfg.label)}</span>
              </span>
            </div>
            <div className="pd-field">
              <span className="pd-field-label">{tr('Valuta')}</span>
              <span className="pd-field-value">{offer.currency || 'EUR'}</span>
            </div>
            <div className="pd-field">
              <span className="pd-field-label">{tr('Importo totale')}</span>
              <span className="pd-field-value od-total-field">
                {showTotal ? <strong>{totalLabel}</strong> : <span className="od-total-off">{tr('Non mostrato')}</span>}
                <label className="od-switch" title={totalAuto ? tr('Automatico: mostrato solo se le righe hanno quantità') : undefined}>
                  <input type="checkbox" checked={showTotal} onChange={toggleShowTotal} disabled={savingTotal} />
                  <span className="od-switch-track" aria-hidden><i /></span>
                  <span className="od-switch-text">{showTotal ? tr('Mostrato') : tr('Nascosto')}{totalAuto ? ` · ${tr('automatico')}` : ''}</span>
                </label>
              </span>
            </div>
          </div>
        </section>

        {(offer.visit_id || offer.company_visit_id) && (
          <section className="pd-card pd-card-wide" style={accent(PALM)}>
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>▲</span>{tr('Incontri collegati')}</h3>
            <div className="pd-fields">
              {offer.visit_id && (
                <div className="pd-field">
                  <span className="pd-field-label">{tr('Incontro collegato')}</span>
                  <span className="pd-field-value">
                    <button type="button" className="off-link od-link" onClick={() => navigate(`/visits/${offer.visit_id}`)}>
                      {offer.visit ? `${formatDate(offer.visit.visit_date)} - ${offer.visit.client?.name || ''}` : tr('Vedi incontro')}
                    </button>
                  </span>
                </div>
              )}
              {offer.company_visit_id && (
                <div className="pd-field">
                  <span className="pd-field-label">{tr('Incontro con il fornitore collegato')}</span>
                  <span className="pd-field-value">
                    <button type="button" className="off-link od-link" onClick={() => navigate(`/company-visits/${offer.company_visit_id}`)}>
                      {offer.company_visit ? `${formatDate(offer.company_visit.visit_date)} - ${offer.company_visit.company?.name || ''}` : tr('Vedi incontro con il fornitore')}
                    </button>
                  </span>
                </div>
              )}
            </div>
          </section>
        )}

        {offer.notes && (
          <section className="pd-card pd-card-wide" style={accent(SUDAN)}>
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Note')}</h3>
            <p className="pd-note">{offer.notes}</p>
          </section>
        )}
      </div>

      {/* Items */}
      <section className="pd-panel" style={accent(P)}>
        <div className="pd-panel-head">
          <h2>{tr('Righe ({n})', { n: items.length })}</h2>
          <button type="button" className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/offers/${id}/items/new`)}>
            {tr('+ Aggiungi riga')}
          </button>
        </div>

        {items.length === 0 ? (
          <p className="pd-empty">{tr('Nessuna riga. Clicca "+ Aggiungi riga" per aggiungere righe.')}</p>
        ) : (
          <div className="od-items-wrap">
            <table className="off-table od-items">
              <thead>
                <tr>
                  <th>{tr('Articolo')}</th>
                  <th className="od-num">{tr('€ Unit.')}</th>
                  <th className="od-num">{tr('Q.tà')}</th>
                  {showTotal && <th className="od-num">{tr('Totale')}</th>}
                  <th>{tr('Tipo')}</th>
                  {hasDelivery && <th>{tr('Consegna')}</th>}
                  <th className="od-actions-col" aria-label={tr('Azioni')} />
                </tr>
              </thead>
              <tbody>
                {items.map(item => {
                  const details = [
                    item.serie,
                    item.finitura,
                    item.formato,
                    item.spessore_mm != null ? `${fmtNum(Number(item.spessore_mm))} mm` : null,
                  ].filter(Boolean).join(' · ');
                  const promo = item.promozionale && ((item as any).promo_name || (item as any).promo_from || (item as any).promo_to)
                    ? [(item as any).promo_name, (item as any).promo_from && tr('dal {d}', { d: formatDate((item as any).promo_from) }), (item as any).promo_to && tr('al {d}', { d: formatDate((item as any).promo_to) })].filter(Boolean).join(' ')
                    : '';
                  return (
                    <tr key={item.id} onDoubleClick={() => navigate(`/offers/${id}/items/${item.id}/edit`)}>
                      <td className="od-art">
                        <strong>{item.articolo || '-'}</strong><LifecycleBadge article={(item as any).article} />
                        {details && <small>{details}</small>}
                        {(item.note || (item.attachments && item.attachments.length > 0)) && (
                          <small className="od-note">
                            {item.note && <span title={item.note}>{item.note}</span>}
                            {item.attachments && item.attachments.length > 0 && (
                              <button
                                type="button"
                                className="off-item-att-badge od-att-badge"
                                title={item.attachments.map(a => a.filename).join(', ')}
                                onClick={() => {
                                  item.attachments!.forEach(async (att) => {
                                    try {
                                      const res = await apiService.downloadOfferItemAttachment(id!, item.id, att.id);
                                      if (res.success && res.data?.url) window.open(res.data.url, '_blank');
                                    } catch {}
                                  });
                                }}
                              >
                                📎 {item.attachments.length}
                              </button>
                            )}
                          </small>
                        )}
                      </td>
                      <td className="od-num">
                        {fmtNum(item.prezzo_unitario || 0, { minimumFractionDigits: 2 })}
                        {item.unita_misura && <small> / {item.unita_misura}</small>}
                      </td>
                      <td className="od-num">{item.quantita ? fmtNum(item.quantita) : '-'}</td>
                      {showTotal && <td className="od-num od-strong">€ {fmtNum(item.total_amount || 0, { minimumFractionDigits: 2 })}</td>}
                      <td>
                        <PriceTypeBadge type={offerItemPriceType(item)} />
                        {promo && <small className="od-sub">{promo}</small>}
                      </td>
                      {hasDelivery && <td className="od-nowrap">{item.consegna_prevista ? formatDate(item.consegna_prevista) : '-'}</td>}
                      <td className="od-actions-col">
                        <div className="od-row-actions">
                          <button type="button" className="od-icon-btn" title={tr('Modifica')} aria-label={tr('Modifica')} onClick={() => navigate(`/offers/${id}/items/${item.id}/edit`)}>✎</button>
                          <button type="button" className="od-icon-btn danger" title={tr('Elimina')} aria-label={tr('Elimina')} onClick={() => handleDeleteItem(item.id)}>✕</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {showTotal && (
                <tfoot>
                  <tr>
                    <td colSpan={3} className="od-num">{tr('Importo totale')}</td>
                    <td className="od-num od-strong">{totalLabel}</td>
                    <td colSpan={hasDelivery ? 3 : 2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </section>

      {/* Sent versions (shared component renders its own card; restyled as a panel via .od-versions) */}
      <div className="od-versions" style={accent(PALM)}>
        <OfferVersionsPanel offer={offer} onRecorded={loadOffer} />
      </div>

      {/* Offer-level Attachments */}
      <section className="pd-panel" style={accent(TIGER)}>
        <div className="pd-panel-head">
          <h2>{tr('Allegati ({n})', { n: attachments.length })}</h2>
          <button
            type="button"
            className="pd-btn pd-btn-primary pd-btn-sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingAttachment}
          >
            {uploadingAttachment ? tr('Caricamento...') : tr('+ Carica file')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={e => handleUploadAttachment(e.target.files)}
          />
        </div>

        {attachments.length === 0 ? (
          <p className="pd-empty">{tr('Nessun allegato')}</p>
        ) : (
          <div className="pd-list">
            {attachments.map(att => (
              <div key={att.id} className="pd-row pd-row-static">
                <div style={{ minWidth: 0 }}>
                  <strong className="od-att-name">📎 {att.filename}</strong>
                  <small>{formatFileSize(att.file_size)} · {formatDate(att.created_at)}</small>
                </div>
                <div className="od-att-actions">
                  <button type="button" className="off-action-btn primary" onClick={() => handleDownloadAttachment(att.id)}>{tr('Scarica')}</button>
                  <button type="button" className="off-action-btn danger" onClick={() => handleDeleteAttachment(att.id)}>{tr('Elimina')}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {id && <ChangeHistory entityType="offers" entityId={id} />}
    </div>
  );
};

export default OfferDetail;
