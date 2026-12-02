import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { Claim } from '../types';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';

const STATUS_CONFIG: Record<string, string> = {
  open: 'Aperto',
  in_progress: 'In corso',
  resolved: 'Risolto',
  closed: 'Chiuso',
};
const STATUS_CLASS: Record<string, string> = { open: 'stop', in_progress: 'pause', resolved: 'ok', closed: 'done' };

const SPICE = '#AF6047';  // Spice Route
const SUDAN = '#A46F37';  // Sudan Brown
const TIGER = '#937D64';  // Tiger's Eye

const Field: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="pd-field">
    <span className="pd-field-label">{label}</span>
    <span className={`pd-field-value${!value || value === '-' ? ' empty' : ''}`}>{value && value !== '-' ? value : '—'}</span>
  </div>
);

export const ClaimDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    const loadClaim = async () => {
      try {
        const res = await apiService.getClaimById(id);
        if (res.success && res.data) {
          setClaim(res.data);
        } else {
          setError(tr('Reclamo non trovato'));
        }
      } catch (err) {
        setError(tr('Errore nel caricamento del reclamo'));
      } finally {
        setLoading(false);
      }
    };
    loadClaim();
  }, [id]);

  if (loading) return <div className="pd-page" style={{ textAlign: 'center' }}>{tr('Caricamento...')}</div>;
  if (!claim) return <div className="pd-page" style={{ textAlign: 'center', color: 'var(--pantone-tibetan-red)' }}>{error || tr('Non trovato')}</div>;

  const statusLabel = (STATUS_CONFIG[claim.status] && tr(STATUS_CONFIG[claim.status])) || claim.status;

  return (
    <div className="pd-page">
      <button className="pd-back" onClick={() => navigate('/claims')}>← {tr('Indietro')}</button>

      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Reclamo')}</span>
            {claim.status && <span className={`pd-status ${STATUS_CLASS[claim.status] || ''}`}><i />{statusLabel}</span>}
            {claim.date && <span className="pd-chip">{formatDate(claim.date)}</span>}
          </div>
          <h1 className="pd-title">{claim.client?.name || tr('Dettagli reclamo')}</h1>
          <p className="pd-subtitle">
            {claim.company?.name || '—'}
          </p>
        </div>
        <button className="pd-btn pd-btn-primary" onClick={() => navigate(`/claims/${claim.id}/edit`)}>{tr('Modifica')}</button>
      </header>

      <div className="pd-grid">
        <section className="pd-card" style={{ '--pd-accent': SPICE } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>●</span>{tr('Parti coinvolte')}</h3>
          <div className="pd-fields">
            <Field label={tr('Cliente')} value={claim.client?.name || ''} />
            <Field label={tr('Fornitore')} value={claim.company?.name || ''} />
          </div>
        </section>

        <section className="pd-card" style={{ '--pd-accent': TIGER } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>▲</span>{tr('Stato e data')}</h3>
          <div className="pd-fields">
            <Field label={tr('Data')} value={formatDate(claim.date)} />
            <Field label={tr('Stato')} value={statusLabel || ''} />
          </div>
        </section>

        <section className="pd-card pd-card-wide" style={{ '--pd-accent': SUDAN } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Commenti')}</h3>
          {claim.comments
            ? <p className="pd-note">{claim.comments}</p>
            : <p className="pd-empty">—</p>}
        </section>
      </div>
    </div>
  );
};

export default ClaimDetail;
