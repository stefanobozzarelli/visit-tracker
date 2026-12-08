import { useEffect } from 'react';

/**
 * After saving a client or supplier, the list opens again on that card: it is
 * scrolled to the middle of the screen and lit up for a moment.
 * Cards carry `data-card-id`; runs once `ready` is true and `id` is set.
 */
export function useFocusCard(id: string | null | undefined, ready: boolean, onDone?: () => void) {
  useEffect(() => {
    if (!id || !ready) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const go = () => {
      const el = document.querySelector<HTMLElement>(`[data-card-id="${id}"]`);
      if (!el) {
        if (++tries < 20) timer = setTimeout(go, 100);
        else onDone?.();
        return;
      }
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('lr-card-focus');
      setTimeout(() => el.classList.remove('lr-card-focus'), 2500);
      onDone?.();
    };
    // after the saved scroll position is put back
    timer = setTimeout(go, 150);
    return () => clearTimeout(timer);
  }, [id, ready]); // eslint-disable-line react-hooks/exhaustive-deps
}
