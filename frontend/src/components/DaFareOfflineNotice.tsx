import React from 'react';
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

/** "Sei offline" bar of Da Fare: tasks shown as of the last update, changes only online. */
export const DaFareOfflineNotice: React.FC = () => {
  const offline = useServerOffline();
  if (!offline) return null;
  const when = fmtWhen(getTodosSavedAt());
  return (
    <div className="df-offline" role="status">
      <span className="df-offline-dot" aria-hidden />
      <div>
        <strong>{tr('Sei offline')}</strong>
        <span>
          {when ? tr('Attività aggiornate al {d}.', { d: when }) : tr("Attività dell'ultimo collegamento.")}
          {' '}{tr('Le modifiche si fanno solo online.')}
        </span>
      </div>
    </div>
  );
};

export default DaFareOfflineNotice;
