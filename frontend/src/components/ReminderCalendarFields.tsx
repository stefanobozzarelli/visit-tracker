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
}> = ({ reminder, onReminder, calendarId, onCalendar, offline }) => {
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

  const known = !calendarId || (cals || []).some(c => c.id === calendarId);
  return (
    <div className="fc-grid">
      <div className="fc-field">
        <label htmlFor="reminderAt">⏰ {tr('Promemoria')}</label>
        <div style={{ display: 'flex', gap: 6, minWidth: 0 }}>
          <input id="reminderAt" type="datetime-local" value={reminder} onChange={e => onReminder(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
          {reminder && <button type="button" className="pd-btn pd-btn-sm" onClick={() => onReminder('')} title={tr('Togli promemoria')}>×</button>}
        </div>
        <p className="fc-hint" style={{ margin: '0.3rem 0 0' }}>{tr("A quell'ora ricevi un'email da TradeFlow (e la notifica di Google se scegli un calendario).")}</p>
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
