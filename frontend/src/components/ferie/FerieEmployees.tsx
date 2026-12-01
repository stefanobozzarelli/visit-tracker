import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  LeaveEntry, LeavePerson, Holiday,
  LEAVE_TYPES, ABSENCE_TYPES, MONTHS, WEEKDAYS, PERIOD_LABELS, OVERTIME_LABELS, OvertimeKind,
  ymd, daysInMonth, fmtDate, fmtDays, initials, errorMessage, employeeMonth,
} from '../../utils/ferie';
import { apiService } from '../../services/api';
import { downloadBlob } from '../../utils/downloadBlob';

// Used by pages/Ferie.tsx ("Dipendenti" tab): month by month, for each employee,
// the absences by type and the work on Saturdays, Sundays and other holidays.
const KINDS: OvertimeKind[] = ['sabato', 'domenica', 'festivo'];
const KIND_ONE: Record<OvertimeKind, string> = { sabato: 'Sabato', domenica: 'Domenica', festivo: 'Festivo' };

const shortDate = (d: string) => fmtDate(d, { day: 'numeric', month: 'short' });
const rangeLabel = (a: string, b: string) => (a === b ? `${WEEKDAYS[new Date(a + 'T12:00:00').getDay()].slice(0, 3)} ${shortDate(a)}` : `${shortDate(a)} → ${shortDate(b)}`);

export const EmployeesTab: React.FC<{ people: LeavePerson[]; year: number; month: number }> = ({ people, year: y0, month: m0 }) => {
  const [year, setYear] = useState(y0);
  const [month, setMonth] = useState(m0);
  const [entries, setEntries] = useState<LeaveEntry[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const from = ymd(year, month, 1);
  const to = ymd(year, month, daysInMonth(year, month));
  const employees = useMemo(() => people.filter(p => p.leave_employee), [people]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    apiService.leaveOverview(from, to)
      .then(r => { if (alive) { setEntries(r.data?.entries || []); setHolidays(r.data?.holidays || []); } })
      .catch(e => { if (alive) setError(errorMessage(e, 'Impossibile caricare il mese')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [from, to]);

  const itHol = useMemo(() => new Map(holidays.filter(h => h.country === 'IT').map(h => [h.date, h.name])), [holidays]);
  const rows = useMemo(
    () => employees.map(p => ({ p, m: employeeMonth(entries, p.id, from, to, itHol) })),
    [employees, entries, from, to, itHol],
  );

  const go = (delta: number) => {
    let m = month + delta;
    let y = year;
    if (m < 0) { m = 11; y--; }
    if (m > 11) { m = 0; y++; }
    setMonth(m);
    setYear(y);
  };

  const exportExcel = () => {
    const label = `${MONTHS[month]} ${year}`;
    const sum: any[][] = [[`Dipendenti · ${label}`], [],
      ['Dipendente', ...ABSENCE_TYPES.map(t => LEAVE_TYPES[t].label), 'Totale assenze', ...KINDS.map(k => `Straord. ${OVERTIME_LABELS[k].toLowerCase()}`)]];
    for (const { p, m } of rows) {
      const abs = ABSENCE_TYPES.map(t => m.absenceTotals[t] || 0);
      sum.push([p.name, ...abs, abs.reduce((a, b) => a + b, 0), ...KINDS.map(k => m.overtimeTotals[k])]);
    }
    const det: any[][] = [['Dipendente', 'Voce', 'Dal', 'Al', 'Giorni', 'Note']];
    for (const { p, m } of rows) {
      for (const a of m.absences) {
        det.push([p.name, LEAVE_TYPES[a.entry.type]?.label + (a.entry.period !== 'full' ? ` (${PERIOD_LABELS[a.entry.period].toLowerCase()})` : ''),
          fmtDate(a.start), fmtDate(a.end), a.days, a.entry.note || '']);
      }
      for (const o of m.overtime) {
        det.push([p.name, `Straordinario ${KIND_ONE[o.kind].toLowerCase()}${o.holiday ? ` (${o.holiday})` : ''}`,
          fmtDate(o.date), fmtDate(o.date), o.days, o.note || '']);
      }
    }
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet(sum);
    ws1['!cols'] = [{ wch: 26 }, ...Array(ABSENCE_TYPES.length + 1 + KINDS.length).fill({ wch: 14 })];
    XLSX.utils.book_append_sheet(wb, ws1, 'Riepilogo');
    const ws2 = XLSX.utils.aoa_to_sheet(det);
    ws2['!cols'] = [{ wch: 26 }, { wch: 34 }, { wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Dettaglio');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    downloadBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Dipendenti_${MONTHS[month]}_${year}.xlsx`);
  };

  return (
    <div className="fe-stack fe-employees">
      <div className="fe-toolbar">
        <div className="fe-nav">
          <button className="fe-icon-btn" onClick={() => go(-1)} aria-label="Mese precedente">‹</button>
          <select value={month} onChange={e => setMonth(Number(e.target.value))} aria-label="Mese">
            {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
          <select value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Anno">
            {Array.from({ length: 7 }, (_, i) => y0 - 3 + i).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button className="fe-icon-btn" onClick={() => go(1)} aria-label="Mese successivo">›</button>
        </div>
        {loading && <span className="fe-muted fe-small">Caricamento…</span>}
        <span className="fe-spacer" />
        <button className="fe-btn ghost sm" onClick={exportExcel} disabled={!rows.length || loading}>Excel</button>
        <button className="fe-btn ghost sm" onClick={() => window.print()} disabled={!rows.length}>Stampa</button>
      </div>
      {error && <div className="fe-error">{error}</div>}

      {!employees.length ? (
        <div className="fe-card fe-empty">Nessun dipendente. In “Impostazioni” attiva l’interruttore “Dipendente” per chi deve comparire qui.</div>
      ) : (
        <>
          <section className="fe-card">
            <div className="fe-card-head">
              <h3>Riepilogo {MONTHS[month].toLowerCase()} {year}</h3>
              <small>assenze in giorni lavorativi · straordinari in giorni lavorati</small>
            </div>
            <div className="fe-table-scroll">
              <table className="fe-table">
                <thead>
                  <tr>
                    <th>Dipendente</th>
                    {ABSENCE_TYPES.map(t => <th key={t} className="num"><i className="fe-dot" style={{ background: LEAVE_TYPES[t].color }} />{LEAVE_TYPES[t].label}</th>)}
                    {KINDS.map(k => <th key={k} className="num fe-ot-col">{OVERTIME_LABELS[k]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ p, m }) => (
                    <tr key={p.id}>
                      <td><span className="fe-avatar sm" style={{ background: p.color }}>{initials(p.name)}</span>{p.name}</td>
                      {ABSENCE_TYPES.map(t => <td key={t} className="num">{m.absenceTotals[t] ? fmtDays(m.absenceTotals[t]) : <span className="fe-muted">–</span>}</td>)}
                      {KINDS.map(k => <td key={k} className="num fe-ot-col">{m.overtimeTotals[k] ? <strong>{fmtDays(m.overtimeTotals[k])}</strong> : <span className="fe-muted">–</span>}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {rows.map(({ p, m }) => (
            <section key={p.id} className="fe-card fe-emp-card">
              <div className="fe-card-head">
                <h3><span className="fe-avatar sm" style={{ background: p.color }}>{initials(p.name)}</span>{p.name}</h3>
                <small>{MONTHS[month]} {year}</small>
              </div>
              <div className="fe-emp-cols">
                <div>
                  <h4>Assenze</h4>
                  {m.absences.length ? m.absences.map(a => {
                    const t = LEAVE_TYPES[a.entry.type] || LEAVE_TYPES.altro;
                    return (
                      <div key={a.entry.id} className="fe-emp-row">
                        <span className="fe-tag" style={{ background: t.soft, color: t.text }}>{t.label}{a.entry.period !== 'full' ? ` · ${PERIOD_LABELS[a.entry.period].toLowerCase()}` : ''}</span>
                        <span className="fe-emp-when">{rangeLabel(a.start, a.end)}</span>
                        <span className="fe-emp-days">{fmtDays(a.days)} gg</span>
                        {a.entry.note && <small className="fe-muted">{a.entry.note}</small>}
                      </div>
                    );
                  }) : <p className="fe-muted">Nessuna assenza</p>}
                </div>
                <div>
                  <h4>Straordinari</h4>
                  {KINDS.map(k => {
                    const list = m.overtime.filter(o => o.kind === k);
                    return (
                      <div key={k} className="fe-emp-ot">
                        <div className="fe-emp-ot-head"><strong>{OVERTIME_LABELS[k]}</strong><span>{m.overtimeTotals[k] ? `${fmtDays(m.overtimeTotals[k])} gg` : '–'}</span></div>
                        {list.map(o => (
                          <div key={o.date + o.entry.id} className="fe-emp-row">
                            <span className="fe-emp-when">{rangeLabel(o.date, o.date)}</span>
                            {o.days !== 1 && <span className="fe-emp-days">{fmtDays(o.days)} gg</span>}
                            {(o.holiday || o.note) && <small className="fe-muted">{[o.holiday, o.note].filter(Boolean).join(' · ')}</small>}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
};
