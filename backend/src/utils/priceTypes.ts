/**
 * Kind of price, the same everywhere in the app (invoice lines, Prezzi clienti, offers):
 * standard retail, project price, promotional price, or still to be checked.
 */
export const PRICE_TYPES = ['retail', 'progetto', 'promozionale', 'da_verificare'] as const;
export type PriceType = typeof PRICE_TYPES[number];

export const isPriceType = (v: any): v is PriceType => PRICE_TYPES.includes(v);

/** Reads the kind of price from a free text such as the "TIPO" column of an Excel file. */
export function priceTypeFromText(text: string | null | undefined): PriceType | null {
  const t = String(text || '').toLowerCase();
  if (!t.trim()) return null;
  if (/verific/.test(t)) return 'da_verificare';
  if (/promo/.test(t)) return 'promozionale';
  if (/progett|project|speciale|special/.test(t)) return 'progetto';
  if (/retail|standard|listino|pubblico/.test(t)) return 'retail';
  return null;
}
