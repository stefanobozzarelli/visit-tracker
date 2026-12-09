import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Offer } from '../types';
import { fmtNum } from '../utils/numberFormat';
import { offerItemPriceType, PriceTypeBadge } from '../utils/priceTypes';
import { offerShowsTotal } from '../utils/offerTotal';
import { tr } from '../i18n';
import '../styles/OfferLinesModal.css';

const formatDate = (d: string) => new Date(d).toLocaleDateString(document.documentElement.lang || 'it-IT');

/** Window with the full list of an offer's lines, opened from the offers list. */
export const OfferLinesModal: React.FC<{ offer: Offer; onClose: () => void }> = ({ offer, onClose }) => {
  const navigate = useNavigate();
  const items = [...(offer.items || [])].sort((a: any, b: any) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const showTotal = offerShowsTotal(offer);
  const cur = offer.currency || '€';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="olm-overlay" onClick={onClose}>
      <div className="olm-box" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <header className="olm-head">
          <div style={{ minWidth: 0 }}>
            <div className="olm-kicker">
              {[offer.client?.name, offer.company?.name, offer.offer_date ? formatDate(offer.offer_date) : null].filter(Boolean).join(' · ')}
            </div>
            <h3>{offer.title || tr('Righe dell\'offerta')}</h3>
          </div>
          <button type="button" className="olm-close" onClick={onClose} aria-label={tr('Chiudi')}>✕</button>
        </header>

        <div className="olm-body">
          {items.length === 0 ? (
            <p className="olm-empty">{tr('Nessuna riga in questa offerta')}</p>
          ) : (
            <table className="olm-table">
              <thead>
                <tr>
                  <th>{tr('Articolo')}</th>
                  <th className="olm-num">{tr('€ Unit.')}</th>
                  <th className="olm-num">{tr('Q.tà')}</th>
                  {showTotal && <th className="olm-num">{tr('Totale')}</th>}
                  <th>{tr('Tipo')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map(item => {
                  const details = [item.serie, item.finitura, item.formato,
                    item.spessore_mm != null ? `${fmtNum(Number(item.spessore_mm))} mm` : null].filter(Boolean).join(' · ');
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.articolo || '-'}</strong>
                        {details && <small>{details}</small>}
                        {item.note && <small className="olm-note">{item.note}</small>}
                      </td>
                      <td className="olm-num">
                        {fmtNum(item.prezzo_unitario || 0, { minimumFractionDigits: 2 })}
                        {item.unita_misura && <small className="olm-inline"> / {item.unita_misura}</small>}
                      </td>
                      <td className="olm-num">{item.quantita ? fmtNum(item.quantita) : '-'}</td>
                      {showTotal && <td className="olm-num olm-strong">{fmtNum(item.total_amount || 0, { minimumFractionDigits: 2 })}</td>}
                      <td><PriceTypeBadge type={offerItemPriceType(item)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {offer.notes && <p className="olm-notes">{offer.notes}</p>}
        </div>

        <footer className="olm-foot">
          <div className="olm-total">
            {showTotal && <>
              <span>{tr('Importo totale')}</span>
              <strong>{cur} {fmtNum(offer.total_amount || 0, { minimumFractionDigits: 2 })}</strong>
            </>}
          </div>
          <div className="olm-actions">
            <button type="button" className="pd-btn pd-btn-sm" onClick={onClose}>{tr('Chiudi')}</button>
            <button type="button" className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/offers/${offer.id}`)}>{tr('Apri offerta')}</button>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default OfferLinesModal;
