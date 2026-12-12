/**
 * "Attività" as a separate installable webapp.
 * The same TradeFlow site (same login and data) can be installed a second time from /attivita:
 * that entry turns on the Attività mode (no sidebar, own name and icon) for this window.
 */
const KEY = 'tf_app';
// Also kept in window.name: it stays with the window even where sessionStorage is lost
// (e.g. the installed webapp reopened or reloaded offline)
const WINDOW_NAME = 'tf_app_attivita';

export const isAttivitaApp = (): boolean => {
  try {
    if (window.name === WINDOW_NAME) return true;
    return sessionStorage.getItem(KEY) === 'attivita';
  } catch { return false; }
};

const setHref = (selector: string, href: string) => {
  document.querySelectorAll<HTMLLinkElement>(selector).forEach(l => { l.href = href; });
};

/** Manifest, home-screen name and icons of the current window (read when the user installs it). */
export const applyAppHead = () => {
  const attivita = isAttivitaApp();
  setHref('link[rel="manifest"]', attivita ? '/manifest-attivita.json' : '/manifest.json');
  const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (title) title.content = attivita ? 'Da Fare' : 'TradeFlow';
  document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-icon"]').forEach(l => {
    if (attivita) {
      if (!l.dataset.tfHref) l.dataset.tfHref = l.getAttribute('href') || '';
      l.href = '/apple-touch-icon-attivita.png';
    } else if (l.dataset.tfHref) {
      l.href = l.dataset.tfHref;
    }
  });
  document.title = attivita ? 'Da Fare · TradeFlow' : 'TradeFlow';
};

export const enterAttivitaApp = () => {
  try { sessionStorage.setItem(KEY, 'attivita'); window.name = WINDOW_NAME; } catch { /* ignore */ }
  applyAppHead();
};

export const leaveAttivitaApp = () => {
  try { sessionStorage.removeItem(KEY); if (window.name === WINDOW_NAME) window.name = ''; } catch { /* ignore */ }
  applyAppHead();
};
