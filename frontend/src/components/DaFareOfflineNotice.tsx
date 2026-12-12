import React, { useEffect, useState } from 'react';
import { countPendingTodoWrites } from '../services/offlineTodos';
import { useServerOffline } from '../hooks/useServerOffline';
import { getTodosSavedAt } from '../services/connectivity';
import { tr } from '../i18n';

const fmtWhen = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' });
  const time = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return `${day} ${time}`;
};

/** "Sei offline" bar of Da Fare: tasks as of the last update, changes kept on the device until online. */
export const DaFareOfflineNotice: React.FC = () => {
  const offline = useServerOffline();
  const [pending, setPending] = useState(0);
  useEffect(() => {
    const refresh = () => { countPendingTodoWrites().then(setPending); };
    refresh();
    window.addEventListener('app:queue-changed', refresh);
    window.addEventListener('sync:end', refresh);
    return () => { window.removeEventListener('app:queue-changed', refresh); window.removeEventListener('sync:end', refresh); };
  }, [offline]);
  if (!offline) return null;
  const when = fmtWhen(getTodosSavedAt());
  return (
    <div className="df-offline" role="status">
      <span className="df-offline-dot" aria-hidden />
      <div>
        <strong>{tr('Sei offline')}</strong>
        <span>
          {when ? tr('Attività aggiornate al {d}.', { d: when }) : tr("Attività dell'ultimo collegamento.")}
          {' '}{tr('Le modifiche restano sul dispositivo e partono appena torni online.')}
        </span>
        {pending > 0 && (
          <span className="df-offline-pending">
            {pending === 1 ? tr('1 modifica in attesa di invio') : tr('{n} modifiche in attesa di invio', { n: pending })}
          </span>
        )}
      </div>
    </div>
  );
};

export default DaFareOfflineNotice;
