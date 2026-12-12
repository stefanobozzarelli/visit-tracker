import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { offlineDB } from '../services/offlineDB';
import { tr } from '../i18n';
import { useEffect, useState } from 'react';
import '../styles/OfflineIndicator.css';

interface SyncState {
  status: 'idle' | 'syncing' | 'done' | 'error';
  pendingCount: number;
  conflictCount: number;
  successCount?: number;
}

/** hideOffline: Da Fare shows its own offline notice (read only, nothing is synced later). */
export function OfflineIndicator({ hideOffline = false }: { hideOffline?: boolean } = {}) {
  const { isOnline, isInitialized } = useOnlineStatus();
  const [syncState, setSyncState] = useState<SyncState>({
    status: 'idle',
    pendingCount: 0,
    conflictCount: 0,
  });

  const handleClearQueue = async () => {
    try {
      await offlineDB.clearSyncQueue();
      setSyncState({ status: 'idle', pendingCount: 0, conflictCount: 0 });
    } catch (error) {
      console.warn('[OfflineIndicator] Failed to clear sync queue:', error);
    }
  };

  const updatePendingCounts = async () => {
    try {
      // Ensure DB is initialized before accessing it
      if (!offlineDB.isReady()) {
        await offlineDB.init();
      }

      const queue = await offlineDB.getSyncQueue();
      const conflicts = await offlineDB.getConflictedItems();

      setSyncState((prev) => ({
        ...prev,
        pendingCount: queue.length,
        conflictCount: conflicts.length,
      }));
    } catch (error) {
      console.warn('[OfflineIndicator] Failed to update pending counts:', error);
    }
  };

  useEffect(() => {
    if (!isOnline) {
      setSyncState((prev) => ({ ...prev, status: 'idle' }));
    }
    updatePendingCounts();
  }, [isOnline]);

  useEffect(() => {
    const handleSyncStart = () => {
      setSyncState((prev) => ({ ...prev, status: 'syncing' }));
    };

    const handleSyncEnd = () => {
      setSyncState((prev) => ({ ...prev, status: 'done' }));
      updatePendingCounts();
    };

    const handleSyncComplete = (event: any) => {
      if (event.detail?.success) {
        setSyncState((prev) => ({ ...prev, status: 'done' }));
      } else {
        setSyncState((prev) => ({ ...prev, status: 'error' }));
      }
      updatePendingCounts();
    };

    window.addEventListener('sync:start', handleSyncStart);
    window.addEventListener('sync:end', handleSyncEnd);
    window.addEventListener('sync:complete', handleSyncComplete);

    // Auto-hide "done" message after 3 seconds
    if (syncState.status === 'done') {
      const timer = setTimeout(() => {
        setSyncState((prev) => ({ ...prev, status: 'idle' }));
      }, 3000);
      return () => clearTimeout(timer);
    }

    return () => {
      window.removeEventListener('sync:start', handleSyncStart);
      window.removeEventListener('sync:end', handleSyncEnd);
      window.removeEventListener('sync:complete', handleSyncComplete);
    };
  }, [syncState.status]);

  if (!isInitialized) return null;

  if (isOnline) {
    if (syncState.status === 'syncing') {
      return (
        <div className="offline-indicator online syncing">
          <div className="indicator-content">
            <span className="spinner"></span>
            <span>{syncState.pendingCount !== 1 ? tr('Sincronizzazione di {n} operazioni in sospeso...', { n: syncState.pendingCount }) : tr('Sincronizzazione di {n} operazione in sospeso...', { n: syncState.pendingCount })}</span>
            <button onClick={handleClearQueue} title={tr('Svuota coda')} style={{ marginLeft: '0.75rem', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '1rem', opacity: 0.7, lineHeight: 1 }}>×</button>
          </div>
        </div>
      );
    }

    if (syncState.status === 'done') {
      return (
        <div className="offline-indicator online synced">
          <div className="indicator-content">
            <span className="check-icon">✓</span>
            <span>{tr('Tutte le modifiche sincronizzate')}</span>
          </div>
        </div>
      );
    }

    if (syncState.status === 'error') {
      return (
        <div className="offline-indicator online error">
          <div className="indicator-content">
            <span className="error-icon">❌</span>
            <span>{tr('{n} elementi non sincronizzati - nuovo tentativo in seguito', { n: syncState.pendingCount })}</span>
            <button onClick={handleClearQueue} title={tr('Svuota coda')} style={{ marginLeft: '0.75rem', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '1rem', opacity: 0.7, lineHeight: 1 }}>×</button>
          </div>
        </div>
      );
    }

    if (syncState.pendingCount > 0) {
      return (
        <div className="offline-indicator online pending">
          <div className="indicator-content">
            <span className="pending-icon">⏳</span>
            <span>{syncState.pendingCount !== 1 ? tr('{n} operazioni in sospeso', { n: syncState.pendingCount }) : tr('{n} operazione in sospeso', { n: syncState.pendingCount })}</span>
            {syncState.conflictCount > 0 && <span className="conflict-info">({syncState.conflictCount !== 1 ? tr('{n} conflitti', { n: syncState.conflictCount }) : tr('{n} conflitto', { n: syncState.conflictCount })})</span>}
            <button onClick={handleClearQueue} title={tr('Svuota coda')} style={{ marginLeft: '0.75rem', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '1rem', opacity: 0.7, lineHeight: 1 }}>×</button>
          </div>
        </div>
      );
    }

    return null;
  }

  if (hideOffline) return null;

  return (
    <div className="offline-indicator offline">
      <div className="indicator-content">
        <span className="wifi-icon">📡</span>
        <span>{tr('Modalità offline - I dati verranno sincronizzati quando torni online')}</span>
        {syncState.pendingCount > 0 && <span className="pending-info">({syncState.pendingCount !== 1 ? tr('{n} operazioni in sospeso', { n: syncState.pendingCount }) : tr('{n} operazione in sospeso', { n: syncState.pendingCount })})</span>}
      </div>
    </div>
  );
}
