import { useEffect } from 'react';
import { useOnlineStatus } from './useOnlineStatus';
import { syncEngine } from '../services/syncEngine';
import { offlineDB } from '../services/offlineDB';

export function useOfflineSync() {
  const { isOnline } = useOnlineStatus();

  useEffect(() => {
    if (isOnline) {
      console.log('[Sync] Online detected - triggering sync...');
      // Delay slightly to ensure network is stable
      const timer = setTimeout(async () => {
        try {
          // Ensure DB is initialized before syncing (init is idempotent)
          await offlineDB.init();
          await syncEngine.syncPendingRequests();
        } catch (error) {
          console.error('[Sync] Error during sync:', error);
        }
      }, 500);

      return () => clearTimeout(timer);
    }
  }, [isOnline]);

  // While online, retry queued operations every minute: a request that failed
  // because the server was restarting (a deploy) is queued even though the
  // browser never went offline, so no "back online" event would ever sync it
  useEffect(() => {
    if (!isOnline) return;
    const timer = setInterval(async () => {
      try {
        await offlineDB.init();
        if ((await offlineDB.getSyncQueue()).length > 0) await syncEngine.syncPendingRequests();
      } catch (error) {
        console.error('[Sync] Error during periodic sync:', error);
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [isOnline]);

  // Also listen for manual sync events
  useEffect(() => {
    const handleSyncRequest = async () => {
      if (isOnline) {
        try {
          // Ensure DB is initialized before syncing (init is idempotent)
          await offlineDB.init();
          await syncEngine.syncPendingRequests();
        } catch (error) {
          console.error('[Sync] Error during manual sync:', error);
        }
      }
    };

    window.addEventListener('app:sync', handleSyncRequest);
    return () => window.removeEventListener('app:sync', handleSyncRequest);
  }, [isOnline]);
}
