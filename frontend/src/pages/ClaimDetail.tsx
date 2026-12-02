import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { Claim } from '../types';
import { tr } from '../i18n';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';

const STATUS_CONFIG: Record<string, string> = {
  open: 'Aperto',
  in_progress: 'In corso',
  resolved: 'Risolto',
  closed: 'Chiuso',
};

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

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center' }}>{tr('Caricamento...')}</div>;
  if (!claim) return <div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>{tr('Non trovato')}</div>;

  return (
    <div style={{ padding: '2rem', maxWidth: '900px', margin: '0 auto' }}>
      <button onClick={() => navigate('/claims')} style={{ marginBottom: '1rem', padding: '0.5rem 1rem', background: '#f0f0f0', border: '1px solid #ddd', borderRadius: '4px', cursor: 'pointer' }}>
        ← {tr('Indietro')}
      </button>

      <h1 style={{ marginBottom: '1.5rem' }}>{tr('Dettagli reclamo')}</h1>

      <div style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '2rem', marginBottom: '2rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Cliente')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{claim.client?.name || '-'}</p>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Fornitore')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{claim.company?.name || '-'}</p>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Data')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{formatDate(claim.date)}</p>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Stato')}</label>
            <p style={{ margin: 0, fontSize: '1rem' }}>{(STATUS_CONFIG[claim.status] && tr(STATUS_CONFIG[claim.status])) || claim.status}</p>
          </div>
        </div>

        <div style={{ marginBottom: '2rem' }}>
          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Commenti')}</label>
          <p style={{ margin: 0, fontSize: '1rem', whiteSpace: 'pre-wrap' }}>{claim.comments || '-'}</p>
        </div>

        <div style={{ marginTop: '2rem', paddingTop: '2rem', borderTop: '1px solid #e0e0e0' }}>
          <button
            onClick={() => navigate(`/claims/${claim.id}/edit`)}
            style={{ padding: '0.6rem 1.2rem', background: '#6f303a', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '1rem' }}
          >
            {tr('Modifica')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ClaimDetail;
