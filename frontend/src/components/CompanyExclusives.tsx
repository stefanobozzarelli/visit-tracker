import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { tr } from '../i18n';
import '../styles/Exclusives.css';

/**
 * Supplier card: clients with an exclusive / non-exclusive relationship and the
 * series granted to them. Edited from the client card (Esclusive section).
 */
const fmtDate = (d?: string | null) => {
  const m = d ? String(d).match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

export const CompanyExclusives: React.FC<{ companyId: string }> = ({ companyId }) => {
  const navigate = useNavigate();
  const [terms, setTerms] = useState<any[]>([]);
  const [series, setSeries] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    apiService.getCompanyTerms(companyId)
      .then(r => { setTerms(r.data?.terms || []); setSeries(r.data?.series || []); })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [companyId]);

  // One row per client: relationship + its series
  const clients = new Map<string, { id: string; name: string; t?: any; s: any[] }>();
  for (const t of terms) clients.set(t.client_id, { id: t.client_id, name: t.client_name, t, s: [] });
  for (const s of series) {
    const c = clients.get(s.client_id) || { id: s.client_id, name: s.client_name, s: [] };
    c.s.push(s); clients.set(s.client_id, c);
  }
  const rows = [...clients.values()].sort((a, b) => a.name.localeCompare(b.name));
  const exclusiveCount = terms.filter(t => t.exclusivity === 'esclusiva').length;

  return (
    <div className="cd-card">
      <div className="cd-card-header">
        <h3>{tr('Esclusive ({n})', { n: exclusiveCount })}{series.length > 0 && <span className="sd-h-sub"> · {tr('{n} serie concesse', { n: series.length })}</span>}</h3>
      </div>
      {!loaded ? <div className="cd-empty">{tr('Caricamento…')}</div> : rows.length === 0 ? (
        <div className="cd-empty">{tr('Nessuna esclusiva registrata. Si imposta dalla scheda del cliente, sezione Esclusive.')}</div>
      ) : (
        <div className="cd-list">
          {rows.map(c => (
            <div key={c.id} className="cd-list-item" onClick={() => navigate(`/clients/${c.id}/esclusive`)}>
              <div className="cd-list-main">
                <div className="cd-list-title">{c.name}</div>
                <div className="cd-list-sub">
                  {[c.t?.territory, c.t?.valid_to ? tr('fino al {date}', { date: fmtDate(c.t.valid_to) }) : '',
                    c.s.length ? tr('Serie: {list}', { list: c.s.map(s => s.series + (s.decision ? ` (${s.decision})` : '')).join(', ') }) : ''].filter(Boolean).join(' · ') || '-'}
                </div>
              </div>
              {c.t?.exclusivity && <span className={`ex-badge ${c.t.exclusivity}`}>{c.t.exclusivity === 'esclusiva' ? tr('Esclusiva') : tr('Non esclusiva')}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
