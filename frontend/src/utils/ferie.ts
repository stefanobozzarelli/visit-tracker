// Shared helpers of the Ferie (leave planner) module

export interface LeavePerson { id: string; name: string; email: string; color: string; leave_enabled: boolean; leave_admin: boolean; leave_only: boolean; leave_employee?: boolean; role: string }
export interface LeaveEntry { id: string; user_id: string; start_date: string; end_date: string; type: string; period: 'full' | 'am' | 'pm'; note: string | null; created_by: string | null; working_days: number }
export interface Closure { id: string; company_id: string; company_name: string; company_country: string; start_date: string; end_date: string; scopes: string[]; note: string | null; created_by: string | null }
export interface Holiday { date: string; country: string; name: string; source: 'calendar' | 'custom'; id?: string }
export interface Country { code: string; name: string; flag: string }
export interface LeaveMe { id: string; name: string; enabled: boolean; admin: boolean; master: boolean }
export interface LeaveCompany { id: string; name: string; country: string }

export const LEAVE_TYPES: Record<string, { label: string; color: string; soft: string; text: string }> = {
  ferie:     { label: 'Ferie',     color: '#6F303A', soft: '#F3E4E6', text: '#5A2630' },
  permesso:  { label: 'Permesso',  color: '#A46F37', soft: '#F3E8DA', text: '#7A5410' },
  malattia:  { label: 'Malattia',  color: '#AF6047', soft: '#F3DEDB', text: '#5A2630' },
  trasferta: { label: 'Trasferta', color: '#937D64', soft: '#EEE8E1', text: '#5C4D3C' },
  altro:     { label: 'Altro',     color: '#7A7570', soft: '#E7E4E0', text: '#4A4642' },
  lavoro:    { label: 'In servizio', color: '#2F6E72', soft: '#E3F1F2', text: '#24575A' },
};

/** 'lavoro' is not an absence: work on a Saturday, Sunday or holiday (e.g. a trade fair) */
export const PRESENCE_TYPE = 'lavoro';
export const isPresence = (e: { type: string }) => e.type === PRESENCE_TYPE;
/** Absence types only (summaries, totals) */
export const ABSENCE_TYPES = Object.keys(LEAVE_TYPES).filter(k => k !== PRESENCE_TYPE);

export const PERIOD_LABELS: Record<string, string> = { full: 'Giornata intera', am: 'Mattina', pm: 'Pomeriggio' };

// Colours far apart from each other, so the closed departments are told apart at a glance
export const SCOPES: Record<string, { label: string; short: string; color: string }> = {
  totale:     { label: 'Chiusura totale', short: 'TOT', color: '#6F303A' },
  uffici:     { label: 'Uffici',          short: 'UFF', color: '#937D64' },
  produzione: { label: 'Produzione',      short: 'PRO', color: '#A46F37' },
  spedizioni: { label: 'Spedizioni',      short: 'SPE', color: '#8A8A45' },
  campioni:   { label: 'Campioni',        short: 'CAM', color: '#AF6047' },
};
const SCOPE_ORDER = ['uffici', 'produzione', 'spedizioni', 'campioni'];

/** Background of a closure day square: one solid colour, or equal stripes for several departments. */
export function scopeFill(scopes: string[]): string {
  const list = SCOPE_ORDER.filter(s => scopes.includes(s));
  // Total closure, or every department closed: red
  if (scopes.includes('totale') || list.length === SCOPE_ORDER.length) return SCOPES.totale.color;
  if (!list.length) return '#CFC8BF';
  if (list.length === 1) return SCOPES[list[0]].color;
  const w = 100 / list.length;
  return `linear-gradient(90deg, ${list.map((s, i) => `${SCOPES[s].color} ${i * w}% ${(i + 1) * w}%`).join(', ')})`;
}

export const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
export const WEEKDAYS_SHORT = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
export const WEEKDAYS = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

export const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
export const todayStr = () => {
  const d = new Date();
  return ymd(d.getFullYear(), d.getMonth(), d.getDate());
};
export const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
export const weekday = (date: string) => new Date(date + 'T12:00:00').getDay();
export const isWeekend = (date: string) => { const w = weekday(date); return w === 0 || w === 6; };

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return ymd(d.getFullYear(), d.getMonth(), d.getDate());
}

export function fmtDate(date: string, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' }) {
  return new Date(date + 'T12:00:00').toLocaleDateString('it-IT', opts);
}

export function fmtRange(start: string, end: string) {
  if (start === end) return fmtDate(start, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const a = fmtDate(start, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  const b = fmtDate(end, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${a} → ${b}`;
}

export function workingDays(start: string, end: string, period: string, officeHolidays: Set<string>) {
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (isWeekend(d) || officeHolidays.has(d)) continue;
    n++;
  }
  return period !== 'full' && start === end ? n * 0.5 : n;
}

/** Saturdays, Sundays and office holidays in a period (work on days off) */
export function offDays(start: string, end: string, period: string, officeHolidays: Set<string>) {
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) if (isWeekend(d) || officeHolidays.has(d)) n++;
  return period !== 'full' && start === end ? n * 0.5 : n;
}

/** Label of a day off: Sunday and holidays are 'Festivo', a plain Saturday is 'Prefestivo' */
export function dayOffLabel(date: string, officeHolidays: { has: (d: string) => boolean }): '' | 'Festivo' | 'Prefestivo' {
  if (officeHolidays.has(date) || weekday(date) === 0) return 'Festivo';
  if (weekday(date) === 6) return 'Prefestivo';
  return '';
}

export const fmtDays = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map(p => p[0]).join('').toUpperCase().slice(0, 2) || '?';
}

export function errorMessage(e: any, fallback = 'Operazione non riuscita') {
  return e?.response?.data?.error || e?.response?.data?.message || e?.message || fallback;
}

/** Entries / closures overlapping a period */
export const overlaps = (s: string, e: string, from: string, to: string) => s <= to && e >= from;

// ---- Monthly report for employees (absences + work on days off) ----
export type OvertimeKind = 'sabato' | 'domenica' | 'festivo';
export const OVERTIME_LABELS: Record<OvertimeKind, string> = { sabato: 'Sabati', domenica: 'Domeniche', festivo: 'Altri festivi' };

export interface EmployeeAbsence { entry: LeaveEntry; start: string; end: string; days: number }
export interface EmployeeOvertimeDay { date: string; kind: OvertimeKind; days: number; holiday?: string; note: string | null; entry: LeaveEntry }
export interface EmployeeMonth {
  absences: EmployeeAbsence[];
  absenceTotals: Record<string, number>;
  overtime: EmployeeOvertimeDay[];
  overtimeTotals: Record<OvertimeKind, number>;
}

/**
 * One employee in a period (usually a month): absences cut to the period with their
 * working days, and the Saturdays, Sundays and other holidays worked. A holiday that
 * falls on a Saturday or Sunday counts as a holiday.
 */
export function employeeMonth(entries: LeaveEntry[], userId: string, from: string, to: string, itHolidays: Map<string, string>): EmployeeMonth {
  const office = new Set(itHolidays.keys());
  const mine = entries
    .filter(e => e.user_id === userId && e.start_date <= to && e.end_date >= from)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const absences: EmployeeAbsence[] = [];
  const absenceTotals: Record<string, number> = {};
  const overtime: EmployeeOvertimeDay[] = [];
  const overtimeTotals: Record<OvertimeKind, number> = { sabato: 0, domenica: 0, festivo: 0 };
  for (const e of mine) {
    const start = e.start_date < from ? from : e.start_date;
    const end = e.end_date > to ? to : e.end_date;
    const half = e.period !== 'full' && e.start_date === e.end_date ? 0.5 : 1;
    if (e.type === PRESENCE_TYPE) {
      for (let d = start; d <= end; d = addDays(d, 1)) {
        const w = weekday(d);
        const kind: OvertimeKind | null = office.has(d) ? 'festivo' : w === 0 ? 'domenica' : w === 6 ? 'sabato' : null;
        if (!kind) continue;
        overtime.push({ date: d, kind, days: half, holiday: itHolidays.get(d), note: e.note, entry: e });
        overtimeTotals[kind] += half;
      }
      continue;
    }
    const days = workingDays(start, end, start === end && e.start_date === e.end_date ? e.period : 'full', office);
    absences.push({ entry: e, start, end, days });
    absenceTotals[e.type] = (absenceTotals[e.type] || 0) + days;
  }
  return { absences, absenceTotals, overtime, overtimeTotals };
}
