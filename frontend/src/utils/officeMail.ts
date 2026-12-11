/**
 * Outlook add-in helpers: loads Office.js only on the Outlook panel page and reads the open email
 * (subject, sender, date, text, attachments). Outside Outlook everything resolves to null.
 */
const OFFICE_JS = 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js';

export type MailAttachment = { id: string; name: string; size: number; contentType?: string };

export type MailInfo = {
  subject: string;
  fromName: string;
  fromEmail: string;
  received: Date | null;
  body: string;
  attachments: MailAttachment[];
  /** The whole email can be saved as .eml (Mailbox 1.14) */
  canSaveEml: boolean;
  /** File attachments can be read (Mailbox 1.8) */
  canReadAttachments: boolean;
  /** Link to open this email in Outlook on the web ('' if unknown) */
  webLink: string;
};

let officePromise: Promise<any | null> | null = null;

/** Office.js once Office says it is ready (null when not inside an Office host). */
const loadOfficeHost = (): Promise<any | null> => {
  if (officePromise) return officePromise;
  officePromise = new Promise(resolve => {
    // Office.js removes history.pushState/replaceState (old IE fix): keep them for React Router
    const { pushState, replaceState } = window.history;
    const restore = () => {
      if (!window.history.pushState) window.history.pushState = pushState;
      if (!window.history.replaceState) window.history.replaceState = replaceState;
    };
    const done = (v: any | null) => { restore(); resolve(v); };
    const timer = window.setTimeout(() => done(null), 8000);
    const s = document.createElement('script');
    s.src = OFFICE_JS;
    s.onload = () => {
      const Office = (window as any).Office;
      if (!Office?.onReady) { window.clearTimeout(timer); done(null); return; }
      Office.onReady((info: any) => {
        window.clearTimeout(timer);
        done(info?.host ? Office : null);
      });
    };
    s.onerror = () => { window.clearTimeout(timer); done(null); };
    document.head.appendChild(s);
  });
  return officePromise;
};

/** Office.js with an open email (the Outlook panel), or null when the page is not opened inside Outlook. */
export const loadOffice = (): Promise<any | null> =>
  loadOfficeHost().then(Office => (Office?.context?.mailbox ? Office : null));

/** Office.js inside the big window opened by the panel ("Ingrandisci"), or null. */
export const loadOfficeDialog = (): Promise<any | null> =>
  loadOfficeHost().then(Office => (Office?.context?.ui?.messageParent ? Office : null));

/** The panel can open the big window and talk to it (Dialog API 1.2: messages in both directions). */
export const canOpenBigWindow = (Office: any) => {
  try { return !!Office?.context?.requirements?.isSetSupported('DialogApi', '1.2') && !!Office.context.ui?.displayDialogAsync; } catch { return false; }
};

const supports = (Office: any, v: string) => {
  try { return !!Office.context.requirements.isSetSupported('Mailbox', v); } catch { return false; }
};

const bodyText = (Office: any, item: any): Promise<string> =>
  new Promise(resolve => {
    try {
      item.body.getAsync(Office.CoercionType.Text, (r: any) => resolve(r?.status === 'succeeded' ? String(r.value || '') : ''));
    } catch { resolve(''); }
  });

/** Outlook on the web link of the open email (works for Microsoft 365 mailboxes), or ''. */
const outlookWebLink = (Office: any, item: any): string => {
  try {
    const id = item?.itemId;
    if (!id) return '';
    const mb = Office.context.mailbox;
    const rest = typeof mb.convertToRestId === 'function' ? mb.convertToRestId(id, Office.MailboxEnums.RestVersion.v2_0) : id;
    return `https://outlook.office.com/mail/deeplink/read/${encodeURIComponent(rest)}`;
  } catch { return ''; }
};

/** The email open in Outlook (read mode), or null. */
export const readCurrentMail = async (Office: any): Promise<MailInfo | null> => {
  const item = Office?.context?.mailbox?.item;
  if (!item) return null;
  const body = await bodyText(Office, item);
  const atts: any[] = Array.isArray(item.attachments) ? item.attachments : [];
  return {
    subject: String(item.subject || ''),
    fromName: item.from?.displayName || '',
    fromEmail: item.from?.emailAddress || '',
    received: item.dateTimeCreated ? new Date(item.dateTimeCreated) : null,
    body,
    attachments: atts
      .filter(a => !a.isInline && String(a.attachmentType).toLowerCase() === 'file')
      .map(a => ({ id: a.id, name: a.name, size: a.size || 0, contentType: a.contentType })),
    canSaveEml: typeof item.getAsFileAsync === 'function' && supports(Office, '1.14'),
    canReadAttachments: typeof item.getAttachmentContentAsync === 'function' && supports(Office, '1.8'),
    webLink: outlookWebLink(Office, item),
  };
};

/** Calls `cb` when the user opens another email while the panel is pinned. */
export const onMailChanged = (Office: any, cb: () => void) => {
  try { Office.context.mailbox.addHandlerAsync(Office.EventType.ItemChanged, cb); } catch { /* not supported */ }
};

const base64ToFile = (b64: string, name: string, type: string) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type });
};

const safeName = (s: string) => (s || 'email').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'email';

/** The whole email as an .eml file. */
export const mailAsEml = (Office: any, subject: string): Promise<File | null> =>
  new Promise(resolve => {
    try {
      Office.context.mailbox.item.getAsFileAsync((r: any) => {
        resolve(r?.status === 'succeeded' && r.value ? base64ToFile(r.value, `${safeName(subject)}.eml`, 'message/rfc822') : null);
      });
    } catch { resolve(null); }
  });

/** One file attachment of the email. */
export const attachmentFile = (Office: any, a: MailAttachment): Promise<File | null> =>
  new Promise(resolve => {
    try {
      Office.context.mailbox.item.getAttachmentContentAsync(a.id, (r: any) => {
        const v = r?.value;
        if (r?.status !== 'succeeded' || !v || v.format !== 'base64') { resolve(null); return; }
        resolve(base64ToFile(v.content, a.name, a.contentType || 'application/octet-stream'));
      });
    } catch { resolve(null); }
  });

/** Opens a link in the browser (outside the Outlook panel when possible). */
export const openOutside = (Office: any, url: string) => {
  try {
    if (Office?.context?.ui?.openBrowserWindow) { Office.context.ui.openBrowserWindow(url); return; }
  } catch { /* fall back */ }
  window.open(url, '_blank');
};

/** "RE: I: Fwd: Offerta" → "Offerta" */
export const cleanSubject = (s: string) =>
  (s || '').replace(/^\s*((re|r|fw|fwd|i|inoltro|aw|wg|回复|答复|转发)\s*[:：]\s*)+/i, '').trim();
