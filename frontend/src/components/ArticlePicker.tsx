import React, { useEffect, useRef, useState } from 'react';
import { apiService } from '../services/api';
import { tr } from '../i18n';
import { LifecycleBadge, isOutOfCollection } from '../utils/articleLifecycle';
import { fmtNum } from '../utils/numberFormat';

/** Search in the supplier's price list and pick one article (offers). */
export const ArticlePicker: React.FC<{
  companyId?: string | null;
  selected: any | null;
  onPick: (a: any | null) => void;
  disabled?: boolean;
}> = ({ companyId, selected, onPick, disabled }) => {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!companyId || q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      setLoading(true); setError('');
      try {
        const r = await apiService.lookupArticles(companyId, q.trim());
        setResults(r.data || []); setOpen(true);
      } catch (e: any) { setError(e?.response?.data?.error || e.message); }
      setLoading(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q, companyId]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (!companyId) return null;

  return (
    <div className="ofrf-form-group ofrf-form-full" style={{ marginBottom: '0.75rem' }} ref={box}>
      <label>{tr('Articolo dal listino')}</label>
      {selected ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '0.45rem 0.6rem', border: '1px solid var(--color-border)', borderRadius: 6, background: 'var(--color-white)' }}>
          <strong style={{ fontFamily: 'monospace' }}>{selected.code}</strong>
          <span>{selected.description}</span>
          {selected.list_price != null && <span style={{ color: 'var(--color-text-tertiary)', fontSize: '0.8rem' }}>{tr('listino')} € {fmtNum(selected.list_price, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{selected.unit ? ` / ${selected.unit}` : ''}</span>}
          <LifecycleBadge article={selected} />
          {!disabled && <button type="button" onClick={() => onPick(null)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--color-info)', cursor: 'pointer', fontSize: '0.8rem' }}>{tr('Cambia')}</button>}
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input
            type="text" value={q} disabled={disabled}
            onChange={e => setQ(e.target.value)} onFocus={() => results.length && setOpen(true)}
            placeholder={tr('Cerca per codice o descrizione (facoltativo)')}
          />
          {loading && <span style={{ position: 'absolute', right: 10, top: 9, fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>…</span>}
          {open && results.length > 0 && (
            <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: '100%', marginTop: 2, maxHeight: 280, overflowY: 'auto', background: 'var(--color-white)', border: '1px solid var(--color-border)', borderRadius: 6, boxShadow: '0 6px 18px rgba(0,0,0,0.12)' }}>
              {results.map(a => (
                <button key={a.id} type="button" onClick={() => { onPick(a); setOpen(false); setQ(''); }}
                  style={{ display: 'flex', width: '100%', gap: 8, alignItems: 'center', textAlign: 'left', padding: '0.45rem 0.6rem', border: 'none', borderBottom: '1px solid var(--color-border)', background: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.82rem' }}>
                  <strong style={{ fontFamily: 'monospace' }}>{a.code}</strong>
                  <span style={{ flex: 1, minWidth: 0 }}>{a.description}</span>
                  <LifecycleBadge article={a} />
                </button>
              ))}
            </div>
          )}
          {open && !loading && q.trim().length >= 2 && results.length === 0 && (
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)', marginTop: 4 }}>{tr('Nessun articolo trovato nel listino di questa azienda.')}</div>
          )}
        </div>
      )}
      {error && <div style={{ fontSize: '0.75rem', color: 'var(--color-error)', marginTop: 4 }}>{error}</div>}
      {selected && isOutOfCollection(selected) && (
        <div style={{ marginTop: 6, padding: '0.5rem 0.7rem', borderRadius: 6, background: 'rgba(196,140,40,0.12)', color: '#6e4f10', fontSize: '0.8rem' }}>
          {tr('Questo articolo è fuori collezione: verifica la disponibilità residua o la produzione su richiesta prima di inviare l\'offerta.')}
          {selected.on_request_note && <div style={{ marginTop: 4 }}><strong>{tr('Nota:')}</strong> {selected.on_request_note}</div>}
        </div>
      )}
    </div>
  );
};
