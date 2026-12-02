import React from 'react';
import { tr } from '../i18n';

/**
 * Kind of price, the same everywhere (invoice lines, Prezzi clienti, offers).
 * A new invoice is "Standard retail" unless chosen otherwise; every line can change it.
 */
export type PriceType = 'retail' | 'progetto' | 'promozionale' | 'da_verificare';
export const PRICE_TYPES: Record<PriceType, string> = {
  retail: 'Standard retail',
  progetto: 'Prezzo progetto',
  promozionale: 'Promozionale',
  da_verificare: 'Da verificare',
};
export const PRICE_TYPE_KEYS = Object.keys(PRICE_TYPES) as PriceType[];

const COLORS: Record<PriceType, { bg: string; fg: string; border: string }> = {
  retail: { bg: 'rgba(111, 48, 58,0.08)', fg: '#6F303A', border: 'rgba(111, 48, 58,0.25)' },
  progetto: { bg: 'rgba(138,100,160,0.08)', fg: '#7A5A90', border: 'rgba(138,100,160,0.25)' },
  promozionale: { bg: 'rgba(164,111,55,0.1)', fg: '#87592A', border: 'rgba(164,111,55,0.3)' },
  da_verificare: { bg: 'rgba(200,60,60,0.08)', fg: '#B03A3A', border: 'rgba(200,60,60,0.3)' },
};

export const priceTypeName = (t: string | null | undefined): string =>
  t && (PRICE_TYPES as any)[t] ? tr((PRICE_TYPES as any)[t]) : (t || '');

/** Kind of price of an offer line: the old promo flag counts as "Promozionale". */
export const offerItemPriceType = (i: { tipo_offerta?: string | null; promozionale?: boolean | null }): PriceType =>
  i.promozionale ? 'promozionale' : ((i.tipo_offerta as PriceType) in PRICE_TYPES ? i.tipo_offerta as PriceType : 'retail');

/** Small colored label; `inherited` = taken from the whole invoice, not chosen on the line. */
export const PriceTypeBadge: React.FC<{ type: string | null | undefined; promo?: string | null; inherited?: boolean; style?: React.CSSProperties }> = ({ type, promo, inherited, style }) => {
  if (!type) return null;
  const c = COLORS[type as PriceType] || COLORS.da_verificare;
  const label = priceTypeName(type) + (type === 'promozionale' && promo ? `: ${promo}` : '');
  return (
    <span title={inherited ? tr('Tipo di prezzo della fattura') : undefined} style={{
      display: 'inline-block', padding: '1px 7px', borderRadius: 10, fontSize: '0.72rem', fontWeight: 600, whiteSpace: 'nowrap',
      background: c.bg, color: c.fg, border: `1px ${inherited ? 'dashed' : 'solid'} ${c.border}`, ...style,
    }}>{label}</span>
  );
};

export const PriceTypeSelect: React.FC<{ value: string; onChange: (v: string) => void; empty?: string; disabled?: boolean; style?: React.CSSProperties }> = ({ value, onChange, empty, disabled, style }) => (
  <select value={value} onChange={e => onChange(e.target.value)} disabled={disabled} style={style}>
    {empty !== undefined && <option value="">{empty}</option>}
    {PRICE_TYPE_KEYS.map(k => <option key={k} value={k}>{tr(PRICE_TYPES[k])}</option>)}
  </select>
);
