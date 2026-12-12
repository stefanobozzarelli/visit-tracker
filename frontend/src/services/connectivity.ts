/**
 * Is the server reachable? navigator.onLine alone is not enough (Safari often says
 * "online" with no network), so the API layer also reports what really happened:
 * an answer from the server = reachable, data served from the local copy = not reachable.
 * Used by the Da Fare webapp to show "Sei offline" and to turn off the edit commands.
 */
const EVENT = 'app:connectivity';
const TODOS_SAVED_KEY = 'tf_todos_saved_at';

let unreachable = false;

export const isServerUnreachable = () => unreachable;

export const setServerUnreachable = (value: boolean) => {
  if (unreachable === value) return;
  const backOnline = unreachable && !value;
  unreachable = value;
  // The server answers again: send the changes made offline (see useOfflineSync)
  if (backOnline) window.dispatchEvent(new Event('app:sync'));
  window.dispatchEvent(new Event(EVENT));
};

export const onConnectivityChange = (fn: () => void) => {
  window.addEventListener(EVENT, fn);
  window.addEventListener('online', fn);
  window.addEventListener('offline', fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener('online', fn);
    window.removeEventListener('offline', fn);
  };
};

/** When the list of tasks last came from the server (shown in the offline notice). */
export const markTodosSaved = () => {
  try { localStorage.setItem(TODOS_SAVED_KEY, new Date().toISOString()); } catch { /* ignore */ }
};
export const getTodosSavedAt = (): string | null => {
  try { return localStorage.getItem(TODOS_SAVED_KEY); } catch { return null; }
};
