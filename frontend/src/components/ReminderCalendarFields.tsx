import React, { useEffect, useState } from 'react';
import { apiService } from '../services/api';
import { tr } from '../i18n';

const pad = (n: number) => String(n).padStart(2, '0');
/** ISO date-time → value of <input type="datetime-local"> in the device's time */
export const toLocalInput = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** <input type="datetime-local"> value → ISO (UTC) for the server, or null */
export const fromLocalInput = (v: string): string | null => {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
};

type Cal = { id: string; name: string; primary: boolean; color: string | null };

/**
 * Da Fare: reminder ("allarme", email from TradeFlow + Google notification) and the Google calendar
 * where the due date goes. The calendars are the logged-in user's own (Profilo → Collega Google Calendar).
 */
export const ReminderCalendarFields: React.FC<{
  reminder: string; onReminder: (v: string) => void;
  calendarId: string; onCalendar: (v: string) => void;
  offline?: boolean;
  /** YYYY-MM-DD: proposed as reminder date until the user picks another one */
  dueDate?: string;
}> = ({ reminder, onReminder, calendarId, onCalendar, offline, dueDate }) => {
  const [g, setG] = useState<{ configured: boolean; connected: boolean; email: string | null } | null>(null);
  const [cals, setCals] = useState<Cal[] | null>(null);
  const [calError, setCalError] = useState(false);

  useEffect(() => {
    if (offline) return;
    apiService.googleStatus().then(s => {
      setG(s);
      if (s.connected) apiService.googleCalendars().then(setCals).catch(() => setCalError(true));
    }).catch(() => setG(null));
  }, [offline]);

  const connect = async () => {
    try {
      const url = await apiService.googleConnectUrl(window.location.pathname + window.location.search);
      window.location.href = url;
    } catch { setCalError(true); }
  };

  // Reminder = checkbox + date (defaults to the due date) + optional time (empty = 09:00)
  const [on, setOn] = useState(!!reminder);
  const [date, setDate] = useState(reminder ? reminder.slice(0, 10) : (dueDate || ''));
  const [time, setTime] = useState(reminder ? reminder.slice(11, 16) : '');
  const [dateTouched, setDateTouched] = useState(!!reminder && !!dueDate && reminder.slice(0, 10) !== dueDate);
  // Edit mode: the saved reminder arrives after the first render
  useEffect(() => {
    if (!reminder) return;
    const cur = `${date}T${time || '09:00'}`;
    if (on && cur === reminder) return;
    setOn(true); setDate(reminder.slice(0, 10)); setTime(reminder.slice(11, 16));
    if (dueDate && reminder.slice(0, 10) !== dueDate) setDateTouched(true);
  }, [reminder]);  // eslint-disable-line react-hooks/exhaustive-deps
  // Writing a due date proposes it as the reminder date
  useEffect(() => {
    // (reminder && !on): the saved reminder arrived in this same render, its effect above wins
    if (dateTouched || !dueDate || (reminder && !on)) return;
    setDate(dueDate);
    if (on) onReminder(`${dueDate}T${time || '09:00'}`);
  }, [dueDate]);  // eslint-disable-line react-hooks/exhaustive-deps

  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const push = (o: boolean, d: string, t: string) => onReminder(o && d ? `${d}T${t || '09:00'}` : '');
  const toggle = (o: boolean) => {
    const d = date || dueDate || today();
    setOn(o); setDate(d); push(o, d, time);
  };

  const known = !calendarId || (cals || []).some(c => c.id === calendarId);
  return (
    <div className="fc-grid">
      <div className="fc-field">
        <label className="df-reminder-check">
          <input type="checkbox" checked={on} onChange={e => toggle(e.target.checked)} />
          <span>⏰ {tr('Promemoria')}</span>
        </label>
        <div className={`df-reminder-row${on ? '' : ' off'}`}>
          <input aria-label={tr('Data promemoria')} type="date" value={date} disabled={!on}
            onChange={e => { setDate(e.target.value); setDateTouched(true); push(on, e.target.value, time); }} />
          <input aria-label={tr('Ora (facoltativa)')} type="time" value={time} disabled={!on}
            onChange={e => { setTime(e.target.value); push(on, date, e.target.value); }} />
        </div>
        <p className="fc-hint" style={{ margin: '0.3rem 0 0' }}>
          {on
            ? `${tr("A quell'ora ricevi un'email da TradeFlow (e la notifica di Google se scegli un calendario).")} ${tr("Senza ora: alle 9:00.")}`
            : (dueDate ? tr('Spunta per ricevere il promemoria il giorno della scadenza.') : tr('Spunta per ricevere un promemoria.'))}
        </p>
      </div>
      {g?.configured && (
        <div className="fc-field">
          <label htmlFor="calendarId">📅 {tr('Calendario Google')}</label>
          {g.connected ? (
            <>
              <select id="calendarId" value={calendarId} onChange={e => onCalendar(e.target.value)} disabled={offline}>
                <option value="">{tr('Nessun calendario')}</option>
                {!known && <option value={calendarId}>{tr('Calendario di un altro utente')}</option>}
                {(cals || []).map(c => <option key={c.id} value={c.id}>{c.name}{c.primary ? ` (${tr('principale')})` : ''}</option>)}
              </select>
              <p className="fc-hint" style={{ margin: '0.3rem 0 0' }}>
                {calError ? tr('Non riesco a leggere i tuoi calendari Google.') : `${tr('La scadenza diventa un evento in questo calendario.')}${g.email ? ` (${g.email})` : ''}`}
              </p>
            </>
          ) : (
            <>
              <button type="button" className="pd-btn pd-btn-sm" onClick={connect} disabled={offline}>{tr('Collega Google Calendar')}</button>
              <p className="fc-hint" style={{ margin: '0.3rem 0 0' }}>{tr('Collega il tuo account Google per mettere la scadenza nel tuo calendario.')}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
};
