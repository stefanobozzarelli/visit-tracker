import React from 'react';
import { itNumberFormat } from '../utils/numberFormat';
import { tr } from '../i18n';

/** Shared labels and formatting of the "Prezzi clienti" pages. */

export const KIND_LABELS: Record<string, string> = {
  purchase: 'Acquistato',
  net_price: 'Listino netto',
  offer: 'Offerta',
  cited: 'Prezzo nel testo',
  invoice: 'Fattura',
};

export const NOTE_KIND_LABELS: Record<string, string> = {
  trip: 'Viaggi',
  quotation: 'Quotazioni',
  project: 'Progetti',
  sample: 'Campioni',
  complaint: 'Contestazioni',
  conditions: 'Condizioni',
  contact: 'Contatti',
  other: 'Note',
};

/** Label of the price source written in the file (LISTINO, OFFERTA, TESTO QUOTAZIONI…). */
export const sourceLabel = (r: { kind: string; price_source?: string | null; offer_type?: string | null }) => {
  const s = (r.price_source || '').toUpperCase();
  if (r.kind === 'invoice') return tr('Fattura');
  if (r.kind === 'cited') return s.startsWith('TESTO ') ? tr('Testo {kind}', { kind: s.slice(6).toLowerCase() }) : tr('Testo');
  if (s.startsWith('QUOTAZ')) return tr('Quotazione');
  return KIND_LABELS[r.kind] ? tr(KIND_LABELS[r.kind]) : r.kind;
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
  <span className={`cp-badge cp-badge-${kind}`}>{KIND_LABELS[kind] ? tr(KIND_LABELS[kind]) : kind}</span>
);
