import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import * as G from '../services/GoogleCalendar';

/** Google Calendar link of the logged-in user (Profilo) and their calendars (Da Fare form). */
const router = Router();

/** GET /api/google/status → { configured, connected, email } */
router.get('/status', authMiddleware, async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await G.status((req.user as any).id) }); }
  catch (err: any) { res.status(500).json({ success: false, error: err?.message || String(err) }); }
});

/** GET /api/google/connect?back=/profile → { url } of Google's sign-in page */
router.get('/connect', authMiddleware, (req: Request, res: Response) => {
  if (!G.googleConfigured()) return res.status(503).json({ success: false, error: 'Google Calendar non configurato' });
  const back = String(req.query.back || '/profile');
  res.json({ success: true, data: { url: G.authUrl((req.user as any).id, back.startsWith('/') ? back : '/profile') } });
});

/** Google sends the user back here after sign-in; we go back to the app. */
router.get('/callback', async (req: Request, res: Response) => {
  const st = G.readState(String(req.query.state || ''));
  const back = st?.back && st.back.startsWith('/') ? st.back : '/profile';
  const go = (r: string) => res.redirect(`${G.frontendUrl()}${back}${back.includes('?') ? '&' : '?'}google=${r}`);
  if (!st || !req.query.code) return go(req.query.error === 'access_denied' ? 'denied' : 'error');
  try {
    await G.finishAuth(st.uid, String(req.query.code));
    go('ok');
  } catch (err: any) {
    console.error('[GoogleCalendar] connect error:', err?.message || err);
    go('error');
  }
});

router.post('/disconnect', authMiddleware, async (req: Request, res: Response) => {
  try { await G.disconnect((req.user as any).id); res.json({ success: true }); }
  catch (err: any) { res.status(500).json({ success: false, error: err?.message || String(err) }); }
});

/** GET /api/google/calendars → calendars the user can write to */
router.get('/calendars', authMiddleware, async (req: Request, res: Response) => {
  try { res.json({ success: true, data: await G.listCalendars((req.user as any).id) }); }
  catch (err: any) { res.status(err?.status === 409 ? 409 : 502).json({ success: false, error: err?.message || String(err) }); }
});

export default router;
