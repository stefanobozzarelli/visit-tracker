import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Offer, OfferItem, OfferAttachment, OfferStatus } from '../types';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/Offers.css';
import { fmtNum } from '../utils/numberFormat';
import { LifecycleBadge } from '../utils/articleLifecycle';
import { ChangeHistory } from '../components/ChangeHistory';
import { OfferVersionsPanel } from '../components/OfferVersionsPanel';
import { tr } from '../i18n';

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');
const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

const STATUS_CONFIG: Record<OfferStatus, { label: string; color: string }> = {
  draft:    { label: 'Bozza',    color: '#b0b0b0' },
  sent:     { label: 'Inviata',  color: '#3498DB' },
  accepted: { label: 'Accettata', color: '#2ECC71' },
  rejected: { label: 'Rifiutata', color: '#E74C3C' },
  expired:  { label: 'Scaduta',  color: '#8B7D6E' },
};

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
  if (loading) return <div className="off-page"><div className="off-loading">{tr('Caricamento...')}</div></div>;
  if (!offer) return <div className="off-page"><div className="off-loading">{tr('Offerta non trovata')}</div></div>;

  const statusCfg = STATUS_CONFIG[offer.status] || STATUS_CONFIG.draft;
  const items = offer.items || [];
  const attachments = offer.attachments || [];

  return (
    <div className="off-page">
      {/* Header */}
      <div className="off-header">
        <div className="off-header-left">
          <button className="off-back-btn" onClick={() => navigate('/offers')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
            {tr('Torna alle offerte')}
          </button>
          <h1>{tr('Dettagli offerta')}</h1>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button
            onClick={() => handleExport('pdf')}
            disabled={exporting}
            style={{ padding: '0.5rem 0.75rem', background: '#AF6047', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer' }}
          >
            PDF
          </button>
          <button
            onClick={() => handleExport('excel')}
            disabled={exporting}
            style={{ padding: '0.5rem 0.75rem', background: '#7A7E3A', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.8125rem', fontWeight: 600, cursor: 'pointer' }}
          >
            Excel
          </button>
          <button className="off-action-btn primary" onClick={() => navigate(`/offers/${id}/edit`)}>{tr('Modifica')}</button>
          {isAdmin && <button className="off-action-btn danger" onClick={handleDelete}>{tr('Elimina')}</button>}
        </div>
      </div>

      {/* Alerts */}
      {error && <div className="off-alert off-alert-error">{error}</div>}
      {success && <div className="off-alert off-alert-success">{success}</div>}

      {/* Info card */}
      <div className="off-detail-card">
        <h3 style={{ margin: '0 0 1rem', fontSize: '1.125rem' }}>{tr('Informazioni offerta')}</h3>
        <div className="off-detail-grid">
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Cliente')}</span>
            <span className="off-detail-value">
              {offer.client ? (
                <button type="button" className="off-link" onClick={() => navigate(`/contacts/${offer.client_id}`)}>
                  {offer.client.name}
                </button>
              ) : offer.client_id || '-'}
            </span>
          </div>
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Fornitore')}</span>
            <span className="off-detail-value">{offer.company?.name || '-'}</span>
          </div>
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Progetto')}</span>
            <span className="off-detail-value">
              {offer.project_id ? (
                <button type="button" className="off-link" onClick={() => navigate(`/projects/${offer.project_id}`)}>
                  {offer.project?.project_name || tr('Progetto #{id}', { id: offer.project_id.substring(0, 8) })}
                </button>
              ) : '-'}
            </span>
          </div>
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Data offerta')}</span>
            <span className="off-detail-value">{formatDate(offer.offer_date)}</span>
          </div>
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Valida fino al')}</span>
            <span className="off-detail-value">{offer.valid_until ? formatDate(offer.valid_until) : '-'}</span>
          </div>
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Stato')}</span>
            <span className="off-detail-value">
              <span
                className="off-status-badge"
                style={{
                  background: `${statusCfg.color}18`,
                  color: statusCfg.color,
                  borderColor: `${statusCfg.color}33`,
                }}
              >
                <span className="off-status-dot" style={{ backgroundColor: statusCfg.color }} />
                {tr(statusCfg.label)}
              </span>
            </span>
          </div>
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Importo totale')}</span>
            <span className="off-detail-value" style={{ fontWeight: 600, fontSize: '1.125rem' }}>
              {offer.currency || '\u20AC'} {fmtNum(offer.total_amount || 0, { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="off-detail-item">
            <span className="off-detail-label">{tr('Valuta')}</span>
            <span className="off-detail-value">{offer.currency || 'EUR'}</span>
          </div>
          {offer.visit_id && (
            <div className="off-detail-item">
              <span className="off-detail-label">{tr('Incontro collegato')}</span>
              <span className="off-detail-value">
                <button type="button" className="off-link" onClick={() => navigate(`/visits/${offer.visit_id}`)}>
                  {offer.visit ? `${formatDate(offer.visit.visit_date)} - ${offer.visit.client?.name || ''}` : tr('Vedi incontro')}
                </button>
              </span>
            </div>
          )}
          {offer.company_visit_id && (
            <div className="off-detail-item">
              <span className="off-detail-label">{tr('Incontro con il fornitore collegato')}</span>
              <span className="off-detail-value">
                <button type="button" className="off-link" onClick={() => navigate(`/company-visits/${offer.company_visit_id}`)}>
                  {offer.company_visit ? `${formatDate(offer.company_visit.visit_date)} - ${offer.company_visit.company?.name || ''}` : tr('Vedi incontro con il fornitore')}
                </button>
              </span>
            </div>
          )}
          {offer.notes && (
            <div className="off-detail-item off-detail-full">
              <span className="off-detail-label">{tr('Note')}</span>
              <span className="off-detail-value off-notes-text">{offer.notes}</span>
            </div>
          )}
        </div>
      </div>

      {/* Items section - card layout */}
      <div className="off-detail-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.125rem' }}>{tr('Righe ({n})', { n: items.length })}</h3>
          <button
            type="button"
            className="off-btn-new"
            style={{ fontSize: '0.8125rem', padding: '0.4rem 0.875rem' }}
            onClick={() => navigate(`/offers/${id}/items/new`)}
          >
            {tr('+ Aggiungi riga')}
          </button>
        </div>

        {items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-tertiary)', fontSize: '0.875rem' }}>
            {tr('Nessuna riga. Clicca "+ Aggiungi riga" per aggiungere righe.')}
          </div>
        ) : (
          <div className="off-table-wrap">
            <table className="off-table" style={{ fontSize: '0.8125rem' }}>
              <thead>
                <tr>
                  <th>{tr('Serie')}</th>
                  <th>{tr('Articolo')}</th>
                  <th>{tr('Finitura')}</th>
                  <th>{tr('Formato')}</th>
                  <th>{tr('Sp. mm')}</th>
                  <th>{tr('€ Unit.')}</th>
                  <th>{tr('U.M.')}</th>
                  <th>{tr('Q.tà')}</th>
                  <th>{tr('Totale')}</th>
                  <th>{tr('Tipo')}</th>
                  <th>{tr('Consegna')}</th>
                  <th>{tr('Note')}</th>
                  <th>{tr('Allegati')}</th>
                  <th>{tr('Azioni')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map(item => (
                  <tr key={item.id}>
                    <td>{item.serie || '-'}</td>
                    <td>{item.articolo || '-'}<LifecycleBadge article={(item as any).article} /></td>
                    <td>{item.finitura || '-'}</td>
                    <td>{item.formato || '-'}</td>
                    <td>{item.spessore_mm != null ? item.spessore_mm : '-'}</td>
                    <td>{fmtNum(item.prezzo_unitario || 0, { minimumFractionDigits: 2 })}</td>
                    <td>{item.unita_misura || '-'}</td>
                    <td>{fmtNum(item.quantita || 0)}</td>
                    <td style={{ fontWeight: 600 }}>€ {fmtNum(item.total_amount || 0, { minimumFractionDigits: 2 })}</td>
                    <td>
                      <span className={`off-item-tipo ${item.tipo_offerta}`}>
                        {item.tipo_offerta === 'progetto' ? tr('Prog.') : tr('Retail')}
                      </span>
                      {item.promozionale && <span className="off-item-tag promo" style={{ marginLeft: '0.25rem' }} title={[(item as any).promo_name, (item as any).promo_from && tr('dal {d}', { d: formatDate((item as any).promo_from) }), (item as any).promo_to && tr('al {d}', { d: formatDate((item as any).promo_to) })].filter(Boolean).join(' ') || tr('Prezzo promozionale')}>P</span>}
                      {item.promozionale && (item as any).promo_name && <div style={{ fontSize: '0.7rem', color: 'var(--color-text-tertiary)' }}>{(item as any).promo_name}</div>}
                    </td>
                    <td>{item.consegna_prevista ? formatDate(item.consegna_prevista) : '-'}</td>
                    <td style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.note || ''}>{item.note || '-'}</td>
                    <td>
                      {item.attachments && item.attachments.length > 0 ? (
                        <span
                          className="off-item-att-badge"
                          style={{ cursor: 'pointer' }}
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
                        </span>
                      ) : '-'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.25rem' }}>
                        <button type="button" className="off-action-btn primary" onClick={() => navigate(`/offers/${id}/items/${item.id}/edit`)}>{tr('Modifica')}</button>
                        <button type="button" className="off-action-btn danger" onClick={() => handleDeleteItem(item.id)}>{tr('Elimina')}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sent versions */}
      <OfferVersionsPanel offer={offer} onRecorded={loadOffer} />

      {/* Offer-level Attachments */}
      <div className="off-detail-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.125rem' }}>{tr('Allegati ({n})', { n: attachments.length })}</h3>
          <button
            type="button"
            className="off-btn-new"
            style={{ fontSize: '0.8125rem', padding: '0.4rem 0.875rem' }}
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
          <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--color-text-tertiary)', fontSize: '0.875rem' }}>
            {tr('Nessun allegato')}
          </div>
        ) : (
          <div className="off-attachments-list">
            {attachments.map(att => (
              <div key={att.id} className="off-attachment-row">
                <div className="off-attachment-info">
                  <span className="off-attachment-name">{att.filename}</span>
                  <span className="off-attachment-size">{formatFileSize(att.file_size)}</span>
                  <span className="off-attachment-date">{formatDate(att.created_at)}</span>
                </div>
                <div className="off-attachment-actions">
                  <button type="button" className="off-action-btn primary" onClick={() => handleDownloadAttachment(att.id)}>{tr('Scarica')}</button>
                  <button type="button" className="off-action-btn danger" onClick={() => handleDeleteAttachment(att.id)}>{tr('Elimina')}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {id && <ChangeHistory entityType="offers" entityId={id} />}
    </div>
  );
};

export default OfferDetail;
