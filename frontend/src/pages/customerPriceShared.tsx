import React from 'react';
import { itNumberFormat } from '../utils/numberFormat';

/** Shared labels and formatting of the "Prezzi clienti" pages. */

export const KIND_LABELS: Record<string, string> = {
  purchase: 'Acquistato',
  net_price: 'Listino netto',
  offer: 'Offerta',
  invoice: 'Fattura',
};

export const NOTE_KIND_LABELS: Record<string, string> = {
  quotation: 'Quotazioni',
  project: 'Progetti',
  other: 'Altro',
};

const eur = itNumberFormat({ style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtPrice = (v: any) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? '—' : eur.format(Number(v)));

export const fmtDate = (v: any) => {
  if (!v) return '—';
  const s = String(v).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};

export const totalQty = (q: Record<string, number> | null | undefined) =>
  Object.values(q || {}).reduce((a, b) => a + (Number(b) || 0), 0);

export const SourceBadge: React.FC<{ kind: string }> = ({ kind }) => (
  <span className={`cp-badge cp-badge-${kind}`}>{KIND_LABELS[kind] || kind}</span>
);
