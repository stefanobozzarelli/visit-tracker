import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiService } from '../services/api';
import { tr } from '../i18n';
import {
  LeaveEntry, LeavePerson, LeaveMe, Closure, Holiday, Country, LeaveCompany,
  MONTHS, LEAVE_TYPES, SCOPES, PRESENCE_TYPE, isPresence, isWeekend, todayStr, addDays, ymd, daysInMonth, errorMessage, initials, fmtRange, fmtDate, fmtDays,
} from '../utils/ferie';
import { FeriePlanner } from '../components/ferie/FeriePlanner';
import { LeaveModal, LeaveDraft, ClosureModal, ClosureDraft, Modal, entryToDraft, closureToDraft } from '../components/ferie/FerieModals';
import { ListTab, ClosuresTab, HolidaysTab, AsiaRangeTab, GoogleTab, SettingsTab } from '../components/ferie/FerieTabs';
import { EmployeesTab } from '../components/ferie/FerieEmployees';
import { exportFerieExcel, exportFeriePdf } from '../utils/exportFerie';
import '../styles/ProjectDetail.css';
import '../styles/Ferie.css';

type Tab = 'planner' | 'list' | 'employees' | 'closures' | 'holidays' | 'travel' | 'google' | 'settings';

interface Boot { me: LeaveMe; people: LeavePerson[]; companies: LeaveCompany[]; countries: Country[] }
interface YearData { entries: LeaveEntry[]; closures: Closure[]; holidays: Holiday[] }

const readPref = (k: string, def: string) => { try { return localStorage.getItem(k) ?? def; } catch { return def; } };
const writePref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export const Ferie: React.FC = () => {
  const now = new Date();
  const [boot, setBoot] = useState<Boot | null>(null);
  const [bootError, setBootError] = useState('');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [tab, setTab] = useState<Tab>(() => (readPref('ferie-tab', 'planner') as Tab));
  const [data, setData] = useState<YearData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [showAsia, setShowAsia] = useState(() => readPref('ferie-asia', '1') === '1');
  const [leaveDraft, setLeaveDraft] = useState<LeaveDraft | null>(null);
  const [closureDraft, setClosureDraft] = useState<ClosureDraft | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);

  // On phones the tables become stacked cards: each cell shows its column name,
  // taken from the table header (kept up to date as the tabs re-render)
  useEffect(() => {
    const root = pageRef.current;
    if (!root) return;
    let frame = 0;
    const label = () => {
      frame = 0;
      root.querySelectorAll<HTMLTableElement>('table.fe-table').forEach(t => {
        const heads = Array.from(t.querySelectorAll('thead th')).map(th => (th.textContent || '').trim());
        t.querySelectorAll('tbody tr').forEach(tr => {
          Array.from(tr.children).forEach((td, i) => {
            const l = heads[i] || '';
            if (td.getAttribute('data-label') !== l) td.setAttribute('data-label', l);
          });
        });
      });
    };
    const obs = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(label); });
    obs.observe(root, { childList: true, subtree: true });
    label();
    return () => { obs.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [boot]);

  useEffect(() => writePref('ferie-tab', tab), [tab]);
  useEffect(() => writePref('ferie-asia', showAsia ? '1' : '0'), [showAsia]);

  // Full-page calendar: lock the page scroll, Esc goes back (unless a window is open on top)
  const modalOpen = !!(leaveDraft || closureDraft || exportOpen);
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [fullscreen]);
  useEffect(() => {
    if (!fullscreen || modalOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.fe-asia-pop')) setFullscreen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, modalOpen]);

  const loadBoot = useCallback(async () => {
    try {
      const r = await apiService.leaveBootstrap();
      setBoot(r.data);
    } catch (e) {
      setBootError(errorMessage(e, tr('Impossibile caricare il calendario ferie')));
    }
  }, []);

  const loadYear = useCallback(async (y: number) => {
    setLoading(true);
    setLoadError('');
    try {
      // The year plus a little margin, for periods across New Year
      const r = await apiService.leaveOverview(`${y - 1}-12-01`, `${y + 1}-01-31`);
      setData(r.data);
    } catch (e) {
      setLoadError(errorMessage(e, tr('Impossibile caricare i dati')));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadBoot(); }, [loadBoot]);
  useEffect(() => { if (boot) loadYear(year); }, [boot, year, loadYear]);

  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2500); };
  const refresh = () => loadYear(year);

  const holidays = data?.holidays || [];
  const officeHolidays = useMemo(() => new Set(holidays.filter(h => h.country === 'IT').map(h => h.date)), [holidays]);

  const goMonth = (delta: number) => {
    let m = month + delta;
    let y = year;
    if (m < 0) { m = 11; y--; }
    if (m > 11) { m = 0; y++; }
    setMonth(m);
    setYear(y);
  };
  const goToday = () => { setYear(now.getFullYear()); setMonth(now.getMonth()); };

  const newLeave = useCallback((userId?: string, start?: string, end?: string, type?: string) => {
    if (!boot) return;
    const s = start || todayStr();
    const e = end || s;
    const uid = userId || (boot.me.enabled ? boot.me.id : boot.people[0]?.id);
    if (!uid) { flash(tr('Prima attiva almeno un collaboratore in Impostazioni')); return; }
    // Days picked on the calendar that are all Saturdays, Sundays or holidays: most likely work (e.g. a fair)
    let t = type;
    if (!t && start) {
      let allOff = true;
      for (let d = s; d <= e; d = addDays(d, 1)) if (!isWeekend(d) && !officeHolidays.has(d)) { allOff = false; break; }
      t = allOff ? PRESENCE_TYPE : 'ferie';
    }
    setLeaveDraft({ user_id: uid, start_date: s, end_date: e, type: t || 'ferie', period: 'full', note: '' });
  }, [boot, officeHolidays]);
  const newClosure = (start?: string) => {
    const s = start || todayStr();
    setClosureDraft({ company_id: '', start_date: s, end_date: s, scopes: ['totale'], note: '' });
  };

  if (bootError) {
    return (
      <div className="fe-page">
        <div className="fe-card fe-empty-state">
          <div className="fe-empty-icon">🏖️</div>
          <h2>{tr('Calendario ferie')}</h2>
          <p>{bootError}</p>
          <p className="fe-muted">{tr('Chiedi a un responsabile ferie di attivarti nel calendario.')}</p>
        </div>
      </div>
    );
  }
  if (!boot) return <div className="fe-page"><div className="fe-loading">{tr('Caricamento…')}</div></div>;

  const { me, people, companies, countries } = boot;
  const entries = data?.entries || [];
  const closures = data?.closures || [];
  const today = todayStr();
  const flags = new Map(countries.map(c => [c.code, c]));

  // ---- Top cards ----
  const absentToday = people
    .map(p => ({ p, list: entries.filter(e => !isPresence(e) && e.user_id === p.id && e.start_date <= today && e.end_date >= today) }))
    .filter(x => x.list.length);
  const upcomingMine = entries
    .filter(e => !isPresence(e) && e.user_id === me.id && e.end_date >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  const closedToday = closures.filter(c => c.start_date <= today && c.end_date >= today);
  const horizon = addDays(today, 14);
  const asiaSoon = holidays.filter(h => h.country !== 'IT' && h.date >= today && h.date <= horizon);
  const asiaSoonCountries = [...new Set(asiaSoon.map(h => h.country))];

  const tabs: { key: Tab; label: string; admin?: boolean }[] = [
    { key: 'planner', label: 'Calendario' },
    { key: 'list', label: 'Elenco' },
    { key: 'employees', label: 'Dipendenti', admin: true },
    { key: 'closures', label: 'Chiusure aziende' },
    { key: 'holidays', label: 'Festività' },
    { key: 'travel', label: 'Festività Asia' },
    { key: 'google', label: 'Google Calendar' },
    { key: 'settings', label: 'Impostazioni', admin: true },
  ];
  const activeTab: Tab = (tab === 'settings' || tab === 'employees') && !me.admin ? 'planner' : tab;
  const fs = fullscreen && activeTab === 'planner';

  return (
    <div className="fe-page" ref={pageRef}>
      <header className="fe-header pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Ferie')}</span>
            <span className="pd-chip">{year}</span>
            {me.admin && <span className="pd-chip pd-chip-soft">{tr('Responsabile ferie')}</span>}
          </div>
          <h1 className="pd-title">{tr('Ferie Primula')}</h1>
          <p className="fe-sub pd-subtitle">
            {me.admin ? tr('Responsabile ferie: puoi segnare e modificare le assenze di tutti') : tr('Segna le tue ferie e consulta quelle dei colleghi')}
          </p>
        </div>
        <div className="fe-header-actions">
          <button className="fe-btn ghost" onClick={() => setExportOpen(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
            {tr('Esporta Excel / PDF')}
          </button>
          <button className="fe-btn ghost" onClick={() => newClosure()}>+ {tr('Chiusura azienda')}</button>
          {(me.enabled || me.admin) && <button className="fe-btn primary" onClick={() => newLeave()}>+ {tr('Nuova assenza')}</button>}
        </div>
      </header>

      <div className="fe-cards pd-kpis">
        <div className="fe-stat">
          <div className="fe-stat-label">{tr('Assenti oggi')}</div>
          {absentToday.length ? (
            <div className="fe-faces">
              {absentToday.slice(0, 6).map(({ p, list }) => (
                <span key={p.id} className="fe-face" title={`${p.name} · ${tr(LEAVE_TYPES[list[0].type]?.label || '')}`}>
                  <span className="fe-avatar" style={{ background: p.color }}>{initials(p.name)}</span>
                  <span>{p.name.split(' ')[0]}</span>
                </span>
              ))}
              {absentToday.length > 6 && <span className="fe-more">+{absentToday.length - 6}</span>}
            </div>
          ) : <div className="fe-stat-value ok">{tr('Tutti in ufficio')}</div>}
        </div>
        <div className="fe-stat">
          <div className="fe-stat-label">{tr('Le mie prossime ferie')}</div>
          {upcomingMine ? (
            <button className="fe-stat-link" onClick={() => setLeaveDraft(entryToDraft(upcomingMine))}>
              <div className="fe-stat-value">{fmtRange(upcomingMine.start_date, upcomingMine.end_date)}</div>
              <small>{tr(LEAVE_TYPES[upcomingMine.type]?.label || '')} · {tr('{n} gg lavorativi', { n: fmtDays(upcomingMine.working_days) })}</small>
            </button>
          ) : <div className="fe-stat-value muted">{me.enabled ? tr('Nessuna in programma') : '—'}</div>}
        </div>
        <div className="fe-stat">
          <div className="fe-stat-label">{tr('Aziende chiuse oggi')}</div>
          {closedToday.length ? (
            <div className="fe-stat-list">
              {closedToday.slice(0, 3).map(c => (
                <button key={c.id} className="fe-stat-row" onClick={() => setClosureDraft(closureToDraft(c))}>
                  <strong>{c.company_name}</strong>
                  <span>{c.scopes.map(s => SCOPES[s]?.short).join(' · ')}</span>
                </button>
              ))}
              {closedToday.length > 3 && <small>{tr('e altre {n}', { n: closedToday.length - 3 })}</small>}
            </div>
          ) : <div className="fe-stat-value muted">{tr('Nessuna')}</div>}
        </div>
        <div className="fe-stat">
          <div className="fe-stat-label">{tr('Festività Asia · prossimi 14 giorni')}</div>
          {asiaSoon.length ? (
            <div className="fe-stat-list">
              {asiaSoonCountries.slice(0, 4).map(code => {
                const first = asiaSoon.find(h => h.country === code)!;
                return (
                  <div key={code} className="fe-stat-row static" title={asiaSoon.filter(h => h.country === code).map(h => `${fmtDate(h.date)} ${h.name}`).join('\n')}>
                    <span>{flags.get(code)?.flag} <strong>{flags.get(code)?.name}</strong></span>
                    <span>{fmtDate(first.date, { day: 'numeric', month: 'short' })}</span>
                  </div>
                );
              })}
              {asiaSoonCountries.length > 4 && <small>{tr('e altri {n} paesi', { n: asiaSoonCountries.length - 4 })}</small>}
            </div>
          ) : <div className="fe-stat-value muted">{tr('Nessuna')}</div>}
        </div>
      </div>

      <nav className="fe-tabs" role="tablist">
        {tabs.filter(t => !t.admin || me.admin).map(t => (
          <button key={t.key} role="tab" aria-selected={activeTab === t.key} className={activeTab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>{tr(t.label)}</button>
        ))}
      </nav>

      <div className={fs ? 'fe-fullscreen' : undefined}>
      {activeTab !== 'google' && activeTab !== 'settings' && activeTab !== 'travel' && activeTab !== 'employees' && (
        <div className="fe-toolbar">
          {activeTab === 'planner' ? (
            <div className="fe-nav">
              <button className="fe-icon-btn" onClick={() => goMonth(-1)} aria-label={tr('Mese precedente')}>‹</button>
              <select value={month} onChange={e => setMonth(Number(e.target.value))} aria-label={tr('Mese')}>
                {MONTHS.map((m, i) => <option key={m} value={i}>{tr(m)}</option>)}
              </select>
              <select value={year} onChange={e => setYear(Number(e.target.value))} aria-label={tr('Anno')}>
                {Array.from({ length: 7 }, (_, i) => now.getFullYear() - 3 + i).map(y => <option key={y} value={y}>{y}</option>)}
              </select>
              <button className="fe-icon-btn" onClick={() => goMonth(1)} aria-label={tr('Mese successivo')}>›</button>
              <button className="fe-btn ghost sm" onClick={goToday}>{tr('Oggi')}</button>
            </div>
          ) : (
            <div className="fe-nav">
              <button className="fe-icon-btn" onClick={() => setYear(year - 1)} aria-label={tr('Anno precedente')}>‹</button>
              <strong className="fe-year">{year}</strong>
              <button className="fe-icon-btn" onClick={() => setYear(year + 1)} aria-label={tr('Anno successivo')}>›</button>
            </div>
          )}
          {activeTab === 'planner' && (
            <label className="fe-toggle">
              <input type="checkbox" checked={showAsia} onChange={e => setShowAsia(e.target.checked)} />
              <span>{tr('Mostra festività Asia')}</span>
            </label>
          )}
          {loading && <span className="fe-muted fe-small">{tr('Aggiornamento…')}</span>}
          {activeTab === 'planner' && (
            <>
              <span className="fe-spacer" />
              {fs && (me.enabled || me.admin) && <button className="fe-btn ghost sm" onClick={() => newLeave()}>+ {tr('Nuova assenza')}</button>}
              <button
                className={`fe-btn sm fe-fs-btn ${fs ? 'primary' : 'ghost'}`}
                onClick={() => setFullscreen(!fs)}
                title={fs ? tr('Torna alla vista normale (Esc)') : tr('Mostra il calendario a tutta pagina')}
              >
                {fs ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 14 10 14 10 20" /><polyline points="20 10 14 10 14 4" /><line x1="14" y1="10" x2="21" y2="3" /><line x1="3" y1="21" x2="10" y2="14" /></svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" /><line x1="21" y1="3" x2="14" y2="10" /><line x1="3" y1="21" x2="10" y2="14" /></svg>
                )}
                {fs ? tr('Esci da tutta pagina') : tr('Tutta pagina')}
              </button>
            </>
          )}
        </div>
      )}

      {loadError && <div className="fe-error">{loadError} <button className="fe-link" onClick={refresh}>{tr('Riprova')}</button></div>}

      {activeTab === 'planner' && (
        <FeriePlanner
          year={year}
          month={month}
          me={me}
          people={people}
          entries={entries}
          closures={closures}
          holidays={holidays}
          countries={countries}
          showAsia={showAsia}
          onNewLeave={newLeave}
          onEditLeave={e => setLeaveDraft(entryToDraft(e))}
          onEditClosure={c => setClosureDraft(closureToDraft(c))}
          onNewClosure={s => newClosure(s)}
        />
      )}
      </div>
      {activeTab === 'list' && <ListTab year={year} me={me} people={people} entries={entries} onEdit={e => setLeaveDraft(entryToDraft(e))} />}
      {activeTab === 'closures' && <ClosuresTab year={year} closures={closures} onNew={() => newClosure()} onEdit={c => setClosureDraft(closureToDraft(c))} />}
      {activeTab === 'holidays' && <HolidaysTab year={year} me={me} holidays={holidays} countries={countries} onChanged={refresh} />}
      {activeTab === 'employees' && <EmployeesTab people={people} year={year} month={month} />}
      {activeTab === 'travel' && <AsiaRangeTab countries={countries} />}
      {activeTab === 'google' && <GoogleTab />}
      {activeTab === 'settings' && <SettingsTab me={me} onChanged={() => { loadBoot(); refresh(); }} />}

      {leaveDraft && (
        <LeaveModal
          draft={leaveDraft}
          me={me}
          people={people}
          officeHolidays={officeHolidays}
          onClose={() => setLeaveDraft(null)}
          onSaved={() => { setLeaveDraft(null); flash(tr('Salvato')); refresh(); }}
        />
      )}
      {closureDraft && (
        <ClosureModal
          draft={closureDraft}
          companies={companies}
          canDelete={me.admin || closures.find(c => c.id === closureDraft.id)?.created_by === me.id}
          onClose={() => setClosureDraft(null)}
          onSaved={() => { setClosureDraft(null); flash(tr('Salvato')); refresh(); }}
        />
      )}
      {exportOpen && (
        <ExportModal
          year={year}
          month={month}
          onClose={() => setExportOpen(false)}
          onExport={async (format, from, to, label) => {
            const r = await apiService.leaveOverview(from, to);
            const payload = { from, to, label, people, countries, ...r.data };
            if (format === 'xlsx') exportFerieExcel(payload); else exportFeriePdf(payload);
          }}
        />
      )}
      {toast && <div className="fe-toast">{toast}</div>}
    </div>
  );
};

// ---- Export: period + format ----
const ExportModal: React.FC<{
  year: number; month: number; onClose: () => void;
  onExport: (format: 'xlsx' | 'pdf', from: string, to: string, label: string) => Promise<void>;
}> = ({ year, month, onClose, onExport }) => {
  const [mode, setMode] = useState<'month' | 'year' | 'custom'>('month');
  const [from, setFrom] = useState(ymd(year, month, 1));
  const [to, setTo] = useState(ymd(year, month, daysInMonth(year, month)));
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf'>('');
  const [error, setError] = useState('');

  const range = (): [string, string, string] => {
    if (mode === 'month') return [ymd(year, month, 1), ymd(year, month, daysInMonth(year, month)), `${tr(MONTHS[month])} ${year}`];
    if (mode === 'year') return [`${year}-01-01`, `${year}-12-31`, tr('Anno {year}', { year })];
    return [from, to, `${from}_${to}`];
  };
  const run = async (format: 'xlsx' | 'pdf') => {
    const [f, t, label] = range();
    if (!f || !t || t < f) return setError(tr('Controlla il periodo'));
    setError('');
    setBusy(format);
    try { await onExport(format, f, t, label); onClose(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(''); }
  };

  return (
    <Modal title={tr('Esporta')} onClose={onClose}>
      <div className="fe-field">
        <span>{tr('Periodo')}</span>
        <div className="fe-segmented">
          <button className={mode === 'month' ? 'active' : ''} onClick={() => setMode('month')}>{tr(MONTHS[month])} {year}</button>
          <button className={mode === 'year' ? 'active' : ''} onClick={() => setMode('year')}>{tr('Anno {year}', { year })}</button>
          <button className={mode === 'custom' ? 'active' : ''} onClick={() => setMode('custom')}>{tr('Altro periodo')}</button>
        </div>
      </div>
      {mode === 'custom' && (
        <div className="fe-row2">
          <label className="fe-field"><span>{tr('Dal')}</span><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className="fe-field"><span>{tr('Al')}</span><input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
        </div>
      )}
      <p className="fe-muted fe-small">{tr('Contiene il calendario mese per mese, l’elenco delle assenze, il riepilogo per persona, le chiusure aziende e le festività.')}</p>
      <div className="fe-export-btns">
        <button className="fe-export-btn xlsx" onClick={() => run('xlsx')} disabled={!!busy}>
          <span className="fe-file-badge">XLS</span>
          <span><strong>Excel</strong><small>{busy === 'xlsx' ? tr('Preparazione…') : tr('Per filtrare e rielaborare')}</small></span>
        </button>
        <button className="fe-export-btn pdf" onClick={() => run('pdf')} disabled={!!busy}>
          <span className="fe-file-badge">PDF</span>
          <span><strong>PDF</strong><small>{busy === 'pdf' ? tr('Preparazione…') : tr('Da stampare o inviare')}</small></span>
        </button>
      </div>
      {error && <div className="fe-error">{error}</div>}
    </Modal>
  );
};

export default Ferie;
