import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  LeaveEntry, LeavePerson, LeaveMe, Closure, Holiday, Country,
  LEAVE_TYPES, SCOPES, scopeFill, MONTHS, WEEKDAYS, WEEKDAYS_SHORT, PERIOD_LABELS,
  ymd, daysInMonth, weekday, isWeekend, todayStr, isPresence, dayOffLabel, PRESENCE_TYPE, initials, fmtRange, fmtDate, fmtDays,
} from '../../utils/ferie';

// Used by pages/Ferie.tsx: month grid of collaborators × days, with Italian and
// Asian holidays, supplier closures and the number of people in the office.
interface Props {
  year: number;
  month: number;
  me: LeaveMe;
  people: LeavePerson[];
  entries: LeaveEntry[];
  closures: Closure[];
  holidays: Holiday[];
  countries: Country[];
  showAsia: boolean;
  onNewLeave: (userId?: string, start?: string, end?: string, type?: string) => void;
  onEditLeave: (e: LeaveEntry) => void;
  onEditClosure: (c: Closure) => void;
  onNewClosure: (start: string) => void;
}

// Phones get a vertical day-by-day list instead of the wide month grid
function useIsPhone() {
  const q = '(max-width: 768px)';
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

interface Sel { userId: string; anchor: string; current: string }
interface AsiaPop { date: string; left: number; top: number; bottom: number }

export const FeriePlanner: React.FC<Props> = ({
  year, month, me, people, entries, closures, holidays, countries, showAsia,
  onNewLeave, onEditLeave, onEditClosure, onNewClosure,
}) => {
  const today = todayStr();
  const n = daysInMonth(year, month);
  const days = useMemo(() => Array.from({ length: n }, (_, i) => ymd(year, month, i + 1)), [year, month, n]);
  const from = days[0];
  const to = days[n - 1];
  const flags = useMemo(() => new Map(countries.map(c => [c.code, c])), [countries]);

  const isPhone = useIsPhone();
  const [sel, setSel] = useState<Sel | null>(null);
  const [focusDay, setFocusDay] = useState<string>(today >= from && today <= to ? today : from);
  useEffect(() => { setFocusDay(today >= from && today <= to ? today : from); }, [from, to, today]);

  // Finish a drag-selection anywhere on the page
  useEffect(() => {
    if (!sel) return;
    const up = () => {
      const [a, b] = sel.anchor <= sel.current ? [sel.anchor, sel.current] : [sel.current, sel.anchor];
      setSel(null);
      onNewLeave(sel.userId, a, b);
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, [sel, onNewLeave]);

  const itHol = useMemo(() => {
    const m = new Map<string, Holiday[]>();
    for (const h of holidays) if (h.country === 'IT') m.set(h.date, [...(m.get(h.date) || []), h]);
    return m;
  }, [holidays]);
  const asiaHol = useMemo(() => {
    const m = new Map<string, Holiday[]>();
    for (const h of holidays) if (h.country !== 'IT') m.set(h.date, [...(m.get(h.date) || []), h]);
    return m;
  }, [holidays]);
  const asiaCountries = (d: string) => [...new Set((asiaHol.get(d) || []).map(h => h.country))]
    .sort((a, b) => (flags.get(a)?.name || a).localeCompare(flags.get(b)?.name || b));

  // Floating list of the Asian countries on holiday, anchored to the clicked cell
  // (no backdrop: the calendar stays visible and usable behind it)
  const [asiaDate, setAsiaDate] = useState<string | null>(null);
  const [asiaPop, setAsiaPop] = useState<AsiaPop | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setAsiaDate(null); }, [from, showAsia]);
  useLayoutEffect(() => {
    if (!asiaDate) { setAsiaPop(null); return; }
    const place = () => {
      const el = anchorRef.current;
      if (!el || !el.isConnected) return setAsiaDate(null);
      const r = el.getBoundingClientRect();
      setAsiaPop({ date: asiaDate, left: r.left + r.width / 2, top: r.bottom, bottom: r.top });
    };
    place();
    const close = () => setAsiaDate(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // The popup follows its cell when the grid or the page scrolls
    const onScroll = (e: Event) => { if (!popRef.current?.contains(e.target as Node)) place(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [asiaDate]);

  // person|date → entries (a day can have morning + afternoon)
  const cellMap = useMemo(() => {
    const m = new Map<string, LeaveEntry[]>();
    for (const e of entries) {
      if (e.end_date < from || e.start_date > to) continue;
      for (const d of days) {
        if (d < e.start_date || d > e.end_date) continue;
        const k = `${e.user_id}|${d}`;
        m.set(k, [...(m.get(k) || []), e]);
      }
    }
    return m;
  }, [entries, days, from, to]);

  const monthClosures = useMemo(() => closures.filter(c => c.start_date <= to && c.end_date >= from), [closures, from, to]);
  const closureRows = useMemo(() => {
    const byCompany = new Map<string, { name: string; list: Closure[] }>();
    for (const c of monthClosures) {
      const row = byCompany.get(c.company_id) || { name: c.company_name, list: [] };
      row.list.push(c);
      byCompany.set(c.company_id, row);
    }
    return [...byCompany.entries()].map(([id, r]) => ({ id, ...r })).sort((a, b) => a.name.localeCompare(b.name));
  }, [monthClosures]);

  const isOff = (d: string) => isWeekend(d) || itHol.has(d);
  const presentCount = (d: string) => people.filter(p => {
    const list = (cellMap.get(`${p.id}|${d}`) || []).filter(e => !isPresence(e));
    return !list.some(e => e.period === 'full') && list.length < 2;
  }).length;
  // On days off: how many people are working anyway (e.g. at a fair)
  const onDutyCount = (d: string) => people.filter(p => (cellMap.get(`${p.id}|${d}`) || []).some(isPresence)).length;

  const canEditRow = (userId: string) => me.admin || userId === me.id;
  const inSel = (userId: string, d: string) => {
    if (!sel || sel.userId !== userId) return false;
    const [a, b] = sel.anchor <= sel.current ? [sel.anchor, sel.current] : [sel.current, sel.anchor];
    return d >= a && d <= b;
  };

  const dayClass = (d: string) => [
    isWeekend(d) ? 'we' : '',
    itHol.has(d) ? 'hol' : '',
    d === today ? 'today' : '',
    d === focusDay ? 'focus' : '',
  ].filter(Boolean).join(' ');

  // ---- Focused day details ----
  const focusEntries = people.map(p => ({ p, list: cellMap.get(`${p.id}|${focusDay}`) || [] }));
  const focusAbsent = focusEntries
    .map(x => ({ ...x, list: x.list.filter(e => !isPresence(e)) }))
    .filter(x => x.list.length);
  const focusOnDuty = focusEntries
    .map(x => ({ ...x, list: x.list.filter(isPresence) }))
    .filter(x => x.list.length);
  const focusOffLabel = dayOffLabel(focusDay, itHol);
  const canAddDuty = me.admin || me.enabled;
  const focusClosures = monthClosures.filter(c => c.start_date <= focusDay && c.end_date >= focusDay);
  const focusHol = [...(itHol.get(focusDay) || []), ...(asiaHol.get(focusDay) || [])];

  // ---- Phone: one day per row, so the page scrolls only vertically ----
  if (isPhone) {
    return (
      <div className="fe-agenda">
        {days.map(d => {
          const off = dayOffLabel(d, itHol);
          const it = itHol.get(d) || [];
          const asia = showAsia ? asiaCountries(d) : [];
          const dayEntries = people.flatMap(p => (cellMap.get(`${p.id}|${d}`) || []).map(e => ({ p, e })))
            .filter(({ e }) => !off || isPresence(e));
          const dayClosures = monthClosures.filter(c => c.start_date <= d && c.end_date >= d);
          return (
            <div key={d} className={`fe-agenda-day ${off ? 'off' : ''} ${d === today ? 'today' : ''}`}>
              <div className="fe-agenda-date">
                <strong>{Number(d.slice(8))}</strong>
                <small>{WEEKDAYS[weekday(d)].slice(0, 3)}</small>
              </div>
              <div className="fe-agenda-body">
                <div className="fe-agenda-tags">
                  {d === today && <span className="fe-pill">Oggi</span>}
                  {off && <span className="fe-pill red">{off}{it.length ? ` · ${it.map(h => h.name).join(', ')}` : ''}</span>}
                  {asia.length > 0 && (
                    <span className="fe-agenda-asia" title="Festività Asia">
                      🌏 {asia.map(c => `${flags.get(c)?.flag || ''} ${flags.get(c)?.name || c}`).join(', ')}
                    </span>
                  )}
                </div>
                {dayEntries.map(({ p, e }) => {
                  const t = LEAVE_TYPES[e.type] || LEAVE_TYPES.altro;
                  return (
                    <button key={e.id + p.id} type="button" className="fe-agenda-item" disabled={!canEditRow(p.id)} onClick={() => onEditLeave(e)}>
                      <span className="fe-avatar sm" style={{ background: p.color }}>{initials(p.name)}</span>
                      <span className="fe-agenda-name">{p.name}</span>
                      <span className="fe-tag" style={{ background: t.soft, color: t.text }}>
                        {t.label}{e.period !== 'full' ? ` · ${PERIOD_LABELS[e.period].toLowerCase()}` : ''}
                      </span>
                    </button>
                  );
                })}
                {dayClosures.map(c => (
                  <button key={c.id} type="button" className="fe-agenda-item" onClick={() => onEditClosure(c)}>
                    <span>🏭</span>
                    <span className="fe-agenda-name">{c.company_name}</span>
                    <span className="fe-tag" style={{ background: SCOPES[c.scopes[0]]?.color, color: '#fff' }}>{c.scopes.map(s => SCOPES[s]?.short).join(' · ')}</span>
                  </button>
                ))}
                {!off && !dayEntries.length && <span className="fe-muted fe-small">Tutti in ufficio</span>}
              </div>
              {(me.admin || me.enabled) && (
                <button
                  type="button"
                  className="fe-agenda-add"
                  aria-label={off ? 'Segna chi lavora' : 'Nuova assenza'}
                  onClick={() => onNewLeave(undefined, d, d, off ? PRESENCE_TYPE : undefined)}
                >+</button>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="fe-planner-wrap">
      <div className="fe-grid-scroll">
        <table className="fe-grid" style={{ ['--days' as any]: n }}>
          <thead>
            <tr className="fe-row-days">
              <th className="fe-sticky fe-corner">{MONTHS[month]} {year}</th>
              {days.map(d => (
                <th key={d} className={dayClass(d)} onClick={() => setFocusDay(d)} title={fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}>
                  <span className="wd">{WEEKDAYS_SHORT[weekday(d)]}</span>
                  <span className="dn">{Number(d.slice(8))}</span>
                </th>
              ))}
            </tr>
            <tr className="fe-row-hol">
              <th className="fe-sticky"><span className="fe-row-label">🇮🇹 Festività Italia</span></th>
              {days.map(d => {
                const list = itHol.get(d);
                return (
                  <td key={d} className={dayClass(d)} onClick={() => setFocusDay(d)} title={list?.map(h => h.name).join(' · ')}>
                    {list && <span className="fe-hol-dot" />}
                  </td>
                );
              })}
            </tr>
            {showAsia && (
              <tr className="fe-row-asia">
                <th className="fe-sticky"><span className="fe-row-label">🌏 Festività Asia</span></th>
                {days.map(d => {
                  const codes = asiaCountries(d);
                  if (!codes.length) return <td key={d} className={dayClass(d)} onClick={() => setFocusDay(d)} />;
                  const names = codes.map(c => flags.get(c)?.name || c).join(', ');
                  return (
                    <td key={d} className={`${dayClass(d)} fe-asia-td`}>
                      <button
                        type="button"
                        className={`fe-asia-hol ${asiaDate === d ? 'open' : ''}`}
                        title={`Festa in: ${names}`}
                        onMouseDown={ev => ev.stopPropagation()}
                        aria-label={`Festività Asia il ${fmtDate(d, { day: 'numeric', month: 'long' })}: ${names}`}
                        onClick={ev => {
                          ev.stopPropagation();
                          setFocusDay(d);
                          anchorRef.current = ev.currentTarget;
                          setAsiaDate(asiaDate === d ? null : d);
                        }}
                      >
                        {codes.length}
                      </button>
                    </td>
                  );
                })}
              </tr>
            )}
          </thead>

          <tbody>
            <tr className="fe-section"><th className="fe-sticky" colSpan={1}>Collaboratori</th><td colSpan={n} /></tr>
            {people.map(p => (
              <tr key={p.id} className={`fe-person ${p.id === me.id ? 'mine' : ''}`}>
                <th className="fe-sticky">
                  <span className="fe-avatar" style={{ background: p.color }}>{initials(p.name)}</span>
                  <span className="fe-person-name">{p.name}</span>
                </th>
                {days.map(d => {
                  const list = cellMap.get(`${p.id}|${d}`) || [];
                  const editable = canEditRow(p.id);
                  if (!list.length) {
                    return (
                      <td
                        key={d}
                        className={`${dayClass(d)} fe-cell ${editable ? 'editable' : ''} ${inSel(p.id, d) ? 'selecting' : ''}`}
                        onMouseDown={e => { if (editable && e.button === 0) { e.preventDefault(); setSel({ userId: p.id, anchor: d, current: d }); } }}
                        onMouseEnter={() => { if (sel && sel.userId === p.id) setSel({ ...sel, current: d }); }}
                        onClick={() => setFocusDay(d)}
                      />
                    );
                  }
                  const full = list.find(e => e.period === 'full');
                  const shown = full ? [full] : list;
                  return (
                    <td key={d} className={`${dayClass(d)} fe-cell has`} onClick={() => setFocusDay(d)}>
                      <div className={`fe-bar-wrap ${full ? 'full' : 'half'}`}>
                        {shown.map(e => {
                          const t = LEAVE_TYPES[e.type] || LEAVE_TYPES.altro;
                          const start = e.start_date === d || d === from;
                          const end = e.end_date === d || d === to;
                          // Faded on the days that don't count: days off for an absence, working days for work on days off
                          const off = e.start_date !== e.end_date && (isPresence(e) ? !isOff(d) : isOff(d));
                          return (
                            <button
                              key={e.id}
                              type="button"
                              className={`fe-bar ${start ? 'start' : ''} ${end ? 'end' : ''} ${off ? 'off' : ''} ${e.period}`}
                              style={{ ['--bar' as any]: t.color, ['--bar-soft' as any]: t.soft }}
                              title={`${p.name} · ${t.label}${e.period !== 'full' ? ' (' + PERIOD_LABELS[e.period].toLowerCase() + ')' : ''}\n${fmtRange(e.start_date, e.end_date)} · ${fmtDays(e.working_days)} gg lav.${e.note ? '\n' + e.note : ''}`}
                              onClick={ev => { ev.stopPropagation(); setFocusDay(d); if (canEditRow(p.id)) onEditLeave(e); }}
                            >
                              {start && !off && <span>{t.label[0]}{e.period === 'am' ? '·M' : e.period === 'pm' ? '·P' : ''}</span>}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
            {!people.length && (
              <tr><th className="fe-sticky fe-muted">Nessun collaboratore</th><td colSpan={n} className="fe-muted fe-pad">Attiva i collaboratori in “Impostazioni”.</td></tr>
            )}

            <tr className="fe-presence">
              <th className="fe-sticky"><span className="fe-row-label">In ufficio</span></th>
              {days.map(d => {
                if (isOff(d)) {
                  const w = onDutyCount(d);
                  return <td key={d} className={`${dayClass(d)} ${w ? 'duty' : ''}`} title={w ? `${w} in servizio` : undefined}>{w || ''}</td>;
                }
                const c = presentCount(d);
                const ratio = people.length ? c / people.length : 1;
                return <td key={d} className={`${dayClass(d)} ${ratio < 0.5 ? 'low' : ratio < 0.8 ? 'mid' : ''}`}>{c}</td>;
              })}
            </tr>

            <tr className="fe-section">
              <th className="fe-sticky">
                Chiusure aziende
                <button className="fe-mini-add" onClick={() => onNewClosure(focusDay)} title="Nuova chiusura">+</button>
              </th>
              <td colSpan={n} />
            </tr>
            {closureRows.map(r => (
              <tr key={r.id} className="fe-company">
                <th className="fe-sticky"><span className="fe-company-icon">🏭</span><span className="fe-person-name">{r.name}</span></th>
                {days.map(d => {
                  // Several closures can cover the same day (e.g. offices and shipping with different dates)
                  const here = r.list.filter(x => x.start_date <= d && x.end_date >= d);
                  if (!here.length) return <td key={d} className={dayClass(d)} onClick={() => setFocusDay(d)} />;
                  const scopes = [...new Set(here.flatMap(x => x.scopes))];
                  const c = here[0];
                  return (
                    <td key={d} className={`${dayClass(d)} fe-cell has`}>
                      <button
                        type="button"
                        className="fe-closure"
                        title={`${r.name}\n${here.map(x => `${x.scopes.map(s => SCOPES[s]?.label || s).join(', ')}: ${fmtRange(x.start_date, x.end_date)}${x.note ? ' · ' + x.note : ''}`).join('\n')}`}
                        onClick={() => { setFocusDay(d); onEditClosure(c); }}
                      >
                        <i style={{ background: scopeFill(scopes) }} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            {!closureRows.length && (
              <tr><th className="fe-sticky fe-muted">—</th><td colSpan={n} className="fe-muted fe-pad">Nessuna chiusura aziendale in {MONTHS[month].toLowerCase()}.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="fe-legend">
        <div className="fe-legend-row">
          <span className="fe-legend-title">Ferie dipendenti</span>
          {Object.entries(LEAVE_TYPES).map(([k, t]) => (
            <span key={k}><i style={{ background: t.color }} />{t.label}</span>
          ))}
          <span><i className="half" />Mezza giornata</span>
        </div>
        <div className="fe-legend-row">
          <span className="fe-legend-title">Chiusure aziende</span>
          {Object.entries(SCOPES).map(([k, s]) => (
            <span key={k}><i className="sq" style={{ background: s.color }} />{k === 'totale' ? 'Chiusura totale (o tutti i reparti)' : s.label}</span>
          ))}
          <span><i className="sq" style={{ background: scopeFill(['uffici', 'spedizioni']) }} />Più reparti</span>
        </div>
        <div className="fe-legend-row">
          <span className="fe-legend-title">Festività</span>
          <span><i className="hol" />Festivo IT</span>
          {showAsia && <span><i className="asia" />Festività Asia (clicca per i paesi)</span>}
          <span className="fe-hint">Trascina sulla tua riga per segnare più giorni</span>
        </div>
      </div>

      {asiaPop && (() => {
        const list = asiaHol.get(asiaPop.date) || [];
        const byCountry = asiaCountries(asiaPop.date).map(c => ({ c, names: [...new Set(list.filter(h => h.country === c).map(h => h.name))] }));
        const W = 320;
        const left = Math.max(8, Math.min(asiaPop.left - W / 2, window.innerWidth - W - 8));
        const below = asiaPop.top + 8 + 260 < window.innerHeight;
        const style: React.CSSProperties = below
          ? { left, top: asiaPop.top + 6, width: W }
          : { left, bottom: window.innerHeight - asiaPop.bottom + 6, width: W };
        return (
          <div ref={popRef} className="fe-asia-pop" style={style} role="dialog" aria-label="Paesi asiatici in festa" onMouseDown={e => e.stopPropagation()}>
            <div className="fe-asia-pop-head">
              <div>
                <small>Festività Asia</small>
                <strong>{WEEKDAYS[weekday(asiaPop.date)]} {fmtDate(asiaPop.date, { day: 'numeric', month: 'long', year: 'numeric' })}</strong>
              </div>
              <button className="fe-icon-btn sm" onClick={() => setAsiaDate(null)} aria-label="Chiudi">✕</button>
            </div>
            <div className="fe-asia-pop-list">
              {byCountry.map(({ c, names }) => (
                <div key={c} className="fe-asia-pop-item">
                  <span className="fe-flag">{flags.get(c)?.flag}</span>
                  <div>
                    <strong>{flags.get(c)?.name || c}</strong>
                    <span>{names.join(' · ')}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      <div className="fe-day-panel">
        <div className="fe-day-title">
          <strong>{WEEKDAYS[weekday(focusDay)]} {fmtDate(focusDay, { day: 'numeric', month: 'long', year: 'numeric' })}</strong>
          {focusOffLabel && <span className="fe-pill red">{focusOffLabel}</span>}
          {focusDay === today && <span className="fe-pill">Oggi</span>}
        </div>
        <div className="fe-day-cols">
          <div>
            <h4>{focusOffLabel ? 'Presenze' : 'Assenti'}</h4>
            {focusOffLabel && (
              <>
                {focusOnDuty.length ? focusOnDuty.map(({ p, list }) => (
                  <div key={p.id} className={`fe-day-item ${canEditRow(p.id) ? 'clickable' : ''}`} onClick={() => { if (canEditRow(p.id)) onEditLeave(list[0]); }}>
                    <span className="fe-avatar sm" style={{ background: p.color }}>{initials(p.name)}</span>
                    <span>{p.name}</span>
                    {list.map(e => (
                      <span key={e.id} className="fe-tag" style={{ background: LEAVE_TYPES[e.type]?.soft, color: LEAVE_TYPES[e.type]?.text }} title={e.note || undefined}>
                        {LEAVE_TYPES[e.type]?.label}{e.period !== 'full' ? ` · ${PERIOD_LABELS[e.period].toLowerCase()}` : ''}{e.note ? ` · ${e.note}` : ''}
                      </span>
                    ))}
                  </div>
                )) : <p className="fe-muted">{focusOffLabel}</p>}
                {canAddDuty && (
                  <button className="fe-link fe-small" onClick={() => onNewLeave(undefined, focusDay, focusDay, PRESENCE_TYPE)}>
                    + Segna chi lavora (es. fiera)
                  </button>
                )}
              </>
            )}
            {!focusOffLabel && !focusAbsent.length && <p className="fe-muted">Tutti presenti</p>}
            {!focusOffLabel && focusAbsent.map(({ p, list }) => (
              <div key={p.id} className="fe-day-item">
                <span className="fe-avatar sm" style={{ background: p.color }}>{initials(p.name)}</span>
                <span>{p.name}</span>
                {list.map(e => (
                  <span key={e.id} className="fe-tag" style={{ background: LEAVE_TYPES[e.type]?.soft, color: LEAVE_TYPES[e.type]?.text }}>
                    {LEAVE_TYPES[e.type]?.label}{e.period !== 'full' ? ` · ${PERIOD_LABELS[e.period].toLowerCase()}` : ''}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div>
            <h4>Festività</h4>
            {focusHol.length ? focusHol.map((h, i) => (
              <div key={i} className="fe-day-item">
                <span className="fe-flag">{flags.get(h.country)?.flag}</span>
                <span><strong>{flags.get(h.country)?.name}</strong> — {h.name}</span>
              </div>
            )) : <p className="fe-muted">Nessuna</p>}
          </div>
          <div>
            <h4>Aziende chiuse</h4>
            {focusClosures.length ? focusClosures.map(c => (
              <div key={c.id} className="fe-day-item clickable" onClick={() => onEditClosure(c)}>
                <span>🏭</span>
                <span><strong>{c.company_name}</strong></span>
                {c.scopes.map(s => <span key={s} className="fe-tag" style={{ background: SCOPES[s]?.color, color: '#fff' }}>{SCOPES[s]?.label}</span>)}
              </div>
            )) : <p className="fe-muted">Nessuna</p>}
          </div>
        </div>
      </div>
    </div>
  );
};
