import { useEffect, useState } from 'react';
import { isServerUnreachable, onConnectivityChange } from '../services/connectivity';

/** True when the browser is offline or the server could not be reached (data from the local copy). */
export function useServerOffline(): boolean {
  const read = () => (typeof navigator !== 'undefined' && !navigator.onLine) || isServerUnreachable();
  const [offline, setOffline] = useState(read);
  useEffect(() => onConnectivityChange(() => setOffline(read())), []);
  return offline;
}
