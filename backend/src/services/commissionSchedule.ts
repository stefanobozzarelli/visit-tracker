import { CommissionSchedule, ScheduleCategory } from '../entities/CommissionSchedule';

/**
 * Commission scale ("scala provvigionale") logic: product family of an article, discount tier
 * of an invoice line and the resulting commission %.
 */

/** "45+10" -> 50.5 (chained discounts). Returns null when not a number chain. */
export function chainToPercent(chain: string | null | undefined): number | null {
  if (!chain) return null;
  const parts = String(chain).replace(/%/g, '').split('+').map(p => p.trim().replace(',', '.')).filter(Boolean);
  if (!parts.length) return null;
  let rest = 1;
  for (const p of parts) {
    const n = Number(p);
    if (!isFinite(n)) return null;
    rest *= 1 - n / 100;
  }
  return Math.round((1 - rest) * 10000) / 100;
}

const norm = (s: string) => ` ${String(s || '').toUpperCase().replace(/\s+/g, ' ')} `;

const isWordChar = (ch: string | undefined) => !!ch && /[A-Z0-9À-Ý]/.test(ch);

/** True when `term` is a whole word of `text` (a word start only, when it ends with "*"). */
function hasWord(text: string, term: string): boolean {
  const prefix = term.endsWith('*');
  const t = (prefix ? term.slice(0, -1) : term).toUpperCase();
  if (!t) return false;
  let i = text.indexOf(t);
  while (i >= 0) {
    if (!isWordChar(text[i - 1]) && (prefix || !isWordChar(text[i + t.length]))) return true;
    i = text.indexOf(t, i + 1);
  }
  return false;
}

/**
 * One keyword rule: its words (separated by spaces) must all be there, as whole words. A word
 * can list alternatives with "|" (PIETRA|MARMO), end with "*" to match any word starting with
 * it, and "code:" checks only the start of the article code.
 */
export function ruleMatches(rule: string, code: string, description: string): boolean {
  const words = String(rule || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const codeN = String(code || '').toUpperCase().replace(/^[.\s]+/, '');
  const all = norm(`${code || ''} ${description || ''}`);
  return words.every(w => w.split('|').filter(Boolean).some(alt => {
    if (/^code:/i.test(alt)) return codeN.startsWith(alt.slice(5).toUpperCase());
    return hasWord(all, alt);
  }));
}

export function defaultCategory(schedule: CommissionSchedule): ScheduleCategory | undefined {
  const cats = schedule.categories || [];
  return cats.find(c => c.is_default) || cats[cats.length - 1];
}

/** Family recognised from code/description (first family whose rule matches, else the default one). */
export function autoCategory(schedule: CommissionSchedule, code: string, description: string): ScheduleCategory | undefined {
  for (const c of schedule.categories || []) {
    if (c.is_default) continue;
    if ((c.keywords || []).some(k => ruleMatches(k, code, description))) return c;
  }
  return defaultCategory(schedule);
}

/** Family of a line: the one chosen by hand on the article, else the recognised one. */
export function lineCategory(schedule: CommissionSchedule, manualId: string | null | undefined, code: string, description: string) {
  const manual = manualId ? (schedule.categories || []).find(c => c.id === manualId) : undefined;
  return { category: manual || autoCategory(schedule, code, description), manual: !!manual };
}

/** Discount of a line on the list price: from list/net price, else the discount on the invoice. */
export function lineDiscount(item: { unit_price?: any; list_price?: any; discount_percent?: any; article?: { list_price?: any } | null }): number | null {
  const unit = Number(item.unit_price);
  const list = Number(item.list_price ?? item.article?.list_price);
  if (list > 0 && unit > 0 && unit <= list) return Math.round((1 - unit / list) * 10000) / 100;
  if (item.discount_percent !== null && item.discount_percent !== undefined && item.discount_percent !== '') {
    const d = Number(item.discount_percent);
    if (isFinite(d)) return d;
  }
  return null;
}

// Half a point of tolerance: rounded prices still fall in their tier
const TOLERANCE = 0.5;

export interface LineRate {
  rate: number;          // final % (with country extra)
  base_rate: number;     // % of the scale
  extra: number;         // country extra points
  tier: number | null;   // 1..n, null = net price
  over_steps: number;    // steps beyond the last tier
  discount: number | null;
}

/** Commission % of a line from its family, discount and the client's country. */
export function lineRate(
  schedule: CommissionSchedule,
  category: ScheduleCategory | undefined,
  discount: number | null,
  country?: string | null,
  clientName?: string | null,
  // Choice made on the single invoice: null = automatic (client's country, exclusions),
  // 'skip' = no country extra, a country name = that country's extra whatever the client
  extraOverride?: string | null,
): LineRate {
  let base = 0;
  let tier: number | null = null;
  let overSteps = 0;
  if (category) {
    if (category.net_price) {
      base = Number(category.net_rate) || 0;
    } else {
      const tiers = (schedule.tiers || []).map(t => chainToPercent(t.discount));
      // Rate of a tier, falling back to the previous set one
      const rateAt = (i: number) => {
        for (let j = i; j >= 0; j--) {
          const r = category.rates?.[j];
          if (r !== null && r !== undefined && String(r) !== '') return Number(r);
        }
        return 0;
      };
      let idx = 0;
      if (discount !== null && tiers.length) {
        idx = tiers.findIndex(t => t !== null && discount <= (t as number) + TOLERANCE);
        if (idx < 0) {
          idx = tiers.length - 1;
          const last = tiers[idx];
          if (last !== null && last !== undefined && last < 100) {
            // Further discount on top of the last tier, as a chain (45+15 then +5 ...)
            const further = (1 - (1 - discount / 100) / (1 - last / 100)) * 100;
            const step = Number(schedule.over_step) || 0;
            if (step > 0) overSteps = Math.floor(further / step + 0.1);
          }
        }
      }
      tier = idx + 1;
      base = Math.max(0, rateAt(idx) - overSteps * (Number(schedule.over_minus) || 0));
    }
  }
  let extra = 0;
  const findRule = (c: string) =>
    (schedule.country_rules || []).find(r => r.country && r.country.trim().toLowerCase() === c.trim().toLowerCase());
  if (base > 0 && extraOverride && extraOverride !== 'skip') {
    const rule = findRule(extraOverride);
    if (rule) extra = Number(rule.extra_points) || 0;
  } else if (base > 0 && !extraOverride && country) {
    const rule = findRule(country);
    if (rule) {
      const name = String(clientName || '').toLowerCase();
      const excluded = (rule.excluded_clients || []).some(x => x && name.includes(String(x).trim().toLowerCase()));
      if (!excluded) extra = Number(rule.extra_points) || 0;
    }
  }
  return { rate: Math.round((base + extra) * 100) / 100, base_rate: base, extra, tier, over_steps: overSteps, discount };
}

/** Antoniolupi scale from "PROVVIGIONI ANTONIOLUPI.xlsx" (contract of 06/10/2014). */
export function antoniolupiSchedule(): Partial<CommissionSchedule> {
  const STONE = 'PIETRA|MARMO|STONE|MARBLE|TRAVERTINO|GRANITO|ONICE|ARDESIA|BASALTO';
  return {
    title: 'Scala provvigionale – Agente Primula',
    subtitle: 'Bozzarelli Stefano & C. S.A.S. | Allegata a contratto del 06/10/2014',
    active: true,
    tiers: [{ discount: '45' }, { discount: '45+10' }, { discount: '45+15' }],
    over_step: 5,
    over_minus: 1,
    categories: [
      {
        id: 'imballi', name: 'Imballi e trasporto (nessuna provvigione)', rates: [0, 0, 0], net_price: true, net_rate: 0,
        keywords: ['PALLET', 'GABBIA', 'CRATE', 'IMBALL*', 'PACKING', 'TRASPORTO', 'FREIGHT'],
      },
      {
        id: 'caminetti', name: 'Caminetti speciali', rates: [null, null, null], net_price: true, net_rate: 5,
        keywords: ['CAMINETT*', 'CAMINO', 'FIREPLACE'],
      },
      {
        id: 'profumatori', name: 'Profumatori', rates: [5, 3, 2],
        keywords: ['PROFUM*', 'DIFFUSORE', 'FRAGRANCE'],
      },
      {
        id: 'vasche-pietra', name: 'Vasche in pietra', rates: [5, 4, 3],
        keywords: [`VASCA ${STONE}`, `VASCHE ${STONE}`, `BATHTUB ${STONE}`],
      },
      {
        id: 'anima-tramato', name: 'Lavabi Anima Liquida – Consolle Tramato', rates: [6, 4, 3],
        keywords: ['ANIMA LIQUIDA', 'ANIMALIQUIDA', 'TRAMATO'],
      },
      {
        id: 'rubinetterie-pietra', name: 'Rubinetterie, tappeti e prodotti in pietra elencati', rates: [7, 5, 4],
        keywords: [
          // Rubinetterie
          'MISC', 'MISCEL', 'MISCELATORE', 'RUB', 'RUBINETTO', 'RUBINETTERIA', 'DEVIATORE', 'DOCCETTA', 'EROGAT',
          'EROGATORE', 'SOF', 'SOFFIONE', 'COL.DOC', 'TERMOSTATICO', 'CART', 'MIXER', 'DIVERTER', 'SPOUT',
          'HAND SHOWER', 'SHOWER HEAD', 'INDIGO', 'ESSENTIA',
          // Tappeti
          'TAPPET*', 'RUG', 'CARPET',
          // Lavabi Cheope, Ramses, Teti
          'CHEOPE', 'RAMSES', 'TETI',
          // Rivestimenti in pietra e legno
          'MARULA',
          // Top in pietra / moodlight / colormood
          'STREET', 'code:MR147', 'code:MR154', 'code:MR347', 'code:MR354', 'code:FP147', 'code:FP547', 'LINEADACQUA', 'OKURA',
          // Lavabi integrati
          'code:COVO4754', 'code:COVO5454', 'code:COVO4772', 'code:COVO5472', 'code:MRSL0T', 'code:MRSLOT',
          // Mensole in pietra
          `code:ALA ${STONE}`,
          // Lavabi in pietra
          ...['FLOW', 'NABATEI', 'ARCADIA', 'GRAFFIO', 'AGO', 'SERVO', 'URNA', 'NEOLITICO'].map(n => `code:${n} ${STONE}`),
          'code:NEBULA63', 'code:BREEZEST40', 'code:BREEZEST45',
          // Mobili e tavolini in pietra
          `PANTAREI ${STONE}`, `PIANA ${STONE}`, `BINARIO03 ${STONE}`, 'ORBIT',
        ],
      },
      { id: 'altri', name: 'Altri prodotti', rates: [10, 8, 7], keywords: [], is_default: true },
    ],
    country_rules: [{ country: 'China', extra_points: 3, excluded_clients: ['Halley'] }],
    notes: [
      { title: 'Mediazioni Hong Kong e Giappone', text: 'Sentinel 80%' },
      { title: 'Taiwan e Korea', text: 'No mediatori' },
      { title: 'Cina', text: 'Extra 3% escluso Halley Development (progetto Hitime)\nAnita: 50% mediazione, Halley Development (Hitime) 25%' },
    ],
  };
}
