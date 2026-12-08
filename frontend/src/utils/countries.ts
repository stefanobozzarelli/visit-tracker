/**
 * Countries offered when a client, supplier or meeting zone is entered: the Far East,
 * plus India, Pakistan and Bangladesh, plus Italy and Spain (Stefano, Dec 2026).
 * Any other country can still be added by hand from the country field.
 * Names are stored in English, as they always have been.
 */
export const BASE_COUNTRIES = [
  'China', 'Hong Kong', 'Macau', 'Taiwan', 'Japan', 'South Korea', 'Mongolia',
  'Vietnam', 'Thailand', 'Cambodia', 'Laos', 'Myanmar', 'Malaysia', 'Singapore',
  'Indonesia', 'Philippines', 'Brunei',
  'India', 'Pakistan', 'Bangladesh',
  'Italy', 'Spain',
];

// Other spellings already met, shown as the name in the list
const ALIASES: Record<string, string> = {
  thailandia: 'Thailand', tailandia: 'Thailand',
  italia: 'Italy',
  spagna: 'Spain',
  cina: 'China',
  giappone: 'Japan',
  'corea del sud': 'South Korea', korea: 'South Korea',
};

/** The usual name of a country typed in another way ("Thailandia" → "Thailand"). */
export const canonicalCountry = (name: string): string => {
  const t = (name || '').trim();
  if (!t) return '';
  const low = t.toLowerCase();
  if (ALIASES[low]) return ALIASES[low];
  return BASE_COUNTRIES.find(c => c.toLowerCase() === low) || t;
};

/**
 * The list for a country field: the base countries plus any other one in use
 * (the user's areas, the value already saved), without doubles, in A-Z order.
 */
export const countryOptions = (...extra: (string | null | undefined)[][]): string[] => {
  const byKey = new Map<string, string>();
  for (const c of BASE_COUNTRIES) byKey.set(c.toLowerCase(), c);
  for (const list of extra) for (const raw of list) {
    const c = canonicalCountry(raw || '');
    if (c && !byKey.has(c.toLowerCase())) byKey.set(c.toLowerCase(), c);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
};
