import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { fmtNum, fmtEur } from '../utils/numberFormat';
import { PriceTypeBadge } from '../utils/priceTypes';
import { tr } from '../i18n';

/* Articles and prices of a project: invoice lines and offer lines linked to it */

const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('it-IT') : '—');
const fmtPrice = (v: any) => (v === null || v === undefined ? '—' : fmtEur(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const th: React.CSSProperties = { textAlign: 'left', padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--color-border, #e0e0e0)', fontSize: '0.8rem', color: 'var(--color-text-secondary, #666)', fontWeight: 600, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--color-border, #eee)', fontSize: '0.85rem', verticalAlign: 'top' };
const num: React.CSSProperties = { ...td, textAlign: 'right', whiteSpace: 'nowrap' };
const link: React.CSSProperties = { background: 'none', border: 'none', padding: 0, color: 'var(--color-primary, #6f303a)', cursor: 'pointer', font: 'inherit', textAlign: 'left' };

export const ProjectArticlesPanel: React.FC<{ projectId: string }> = ({ projectId }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState<{ invoices: any[]; offers: any[] } | null>(null);
  const canSeeInvoices = user?.role === 'master_admin' || user?.role === 'manager' || (user?.role === 'admin' && (user as any)?.can_view_revenue);

  useEffect(() => {
    apiService.getProjectArticles(projectId)
      .then(res => { if (res.success && res.data) setData(res.data); })
      .catch(() => setData({ invoices: [], offers: [] }));
  }, [projectId]);

  const rows = useMemo(() => [...(data?.invoices || []), ...(data?.offers || [])]
    .sort((a, b) => (b.date || '').localeCompare(a.date || '')), [data]);
  const invoicedTotal = (data?.invoices || []).reduce((s, r) => s + (Number(r.total) || 0), 0);

  if (!data) return null;
  return (
    <div style={{ marginBottom: '2rem' }}>
      <h2 style={{ margin: '0 0 0.25rem' }}>
        {tr('Articoli e prezzi ({n})', { n: rows.length })}
        {invoicedTotal > 0 && (
          <span style={{ fontSize: '0.9rem', fontWeight: 400, color: '#666', marginLeft: '0.75rem' }}>
            {tr('Fatturato:')} <strong>{fmtEur(invoicedTotal, { maximumFractionDigits: 0 })}</strong>
          </span>
        )}
      </h2>
      <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: '#888' }}>{tr('Righe di fatture e offerte collegate a questo progetto.')}</p>
      {rows.length === 0 ? (
        <p style={{ color: '#888', fontSize: '0.875rem' }}>{tr('Nessun articolo collegato. In fattura, scegli il progetto sulle righe con prezzo progetto.')}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={th}>{tr('Data')}</th><th style={th}>{tr('Fonte')}</th><th style={th}>{tr('Fornitore')}</th>
                <th style={th}>{tr('Codice')}</th><th style={th}>{tr('Articolo')}</th><th style={th}>{tr('Tipo di prezzo')}</th>
                <th style={{ ...th, textAlign: 'right' }}>{tr('Quantità')}</th><th style={{ ...th, textAlign: 'right' }}>{tr('Prezzo')}</th>
                <th style={{ ...th, textAlign: 'right' }}>{tr('Listino fornitore')}</th><th style={{ ...th, textAlign: 'right' }}>{tr('Sconto')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const discount = r.list_price && r.price != null ? `${fmtNum(Math.round((1 - r.price / r.list_price) * 1000) / 10)}%` : '';
                return (
                  <tr key={`${r.source}:${r.id}`}>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(r.date)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {r.source === 'invoice'
                        ? (canSeeInvoices
                          ? <button style={link} onClick={() => navigate(`/amministrazione/fatturato?invoice=${r.invoice_id}`)}>{tr('Fattura n. {n}', { n: r.invoice_number || '—' })}</button>
                          : tr('Fattura n. {n}', { n: r.invoice_number || '—' }))
                        : <button style={link} onClick={() => navigate(`/offers/${r.offer_id}`)}>{tr('Offerta')}</button>}
                    </td>
                    <td style={td}>{r.company_name || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.article_code || '—'}</td>
                    <td style={{ ...td, fontWeight: 600, minWidth: 200 }}>{r.description || '—'}</td>
                    <td style={td}><PriceTypeBadge type={r.price_type} promo={r.promo_name} /></td>
                    <td style={num}>{r.quantity ? `${fmtNum(r.quantity)}${r.unit ? ` ${r.unit}` : ''}` : '—'}</td>
                    <td style={{ ...num, fontWeight: 600 }}>{fmtPrice(r.price)}</td>
                    <td style={num}>{r.list_price ? fmtPrice(r.list_price) : '—'}</td>
                    <td style={num}>{discount}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
