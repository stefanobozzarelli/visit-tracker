import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AuthService } from '../services/AuthService';
import { UserService } from '../services/UserService';
import { PermissionService } from '../services/PermissionService';
import { MicrosoftGraphService } from '../services/MicrosoftGraphService';
import { authMiddleware } from '../middleware/auth';
import { LoginRequest, RegisterRequest, ApiResponse } from '../types';
import { AppDataSource } from '../config/database';
import { UserLoginLog } from '../entities/UserLoginLog';
import { User } from '../entities/User';
import { getJwtSecret } from '../config/jwtSecret';
import { isLoginBlocked, recordLoginFailure, clearLoginFailures } from '../services/loginThrottle';

const router = Router();

// Ferie module flags the frontend needs (menu entry, Ferie-only accounts)
const LANGUAGES = ['it', 'en', 'zh'];
function leaveFlags(u: any) {
  return {
    language: LANGUAGES.includes(u?.language) ? u.language : 'it',
    leave_enabled: !!u?.leave_enabled,
    leave_admin: u?.role === 'master_admin' || !!u?.leave_admin,
    leave_only: !!u?.leave_only,
  };
}
const authService = new AuthService();
const userService = new UserService();
const permissionService = new PermissionService();
const msGraph = new MicrosoftGraphService();

// Only an admin can create users. Self-registration is closed: an open endpoint
// that accepts a role would let anyone create an administrator.
router.post('/register', authMiddleware, async (req: Request, res: Response) => {
  try {
    const callerRole = (req.user as any)?.role;
    if (callerRole !== 'admin' && callerRole !== 'master_admin') {
      return res.status(403).json({ success: false, error: 'Only an admin can create users' });
    }
    const data: RegisterRequest = req.body;
    const allowedRoles = callerRole === 'master_admin'
      ? ['sales_rep', 'manager', 'admin', 'master_admin']
      : ['sales_rep', 'manager', 'admin'];
    if (data.role && !allowedRoles.includes(data.role)) {
      return res.status(403).json({ success: false, error: 'Role not allowed' });
    }
    const result = await authService.register(data);
    const response: ApiResponse<any> = {
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          name: result.user.name,
          role: result.user.role,
          can_view_revenue: !!(result.user as any).can_view_revenue,
          ...leaveFlags(result.user),
        },
        token: result.token,
      },
    };
    res.status(201).json(response);
  } catch (error) {
    console.error('Registration error:', (error as Error).message);
    res.status(400).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

router.post('/login', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  const email = String(req.body?.email || '');
  if (isLoginBlocked(ip, email)) {
    return res.status(429).json({ success: false, error: 'Too many failed attempts. Try again in 15 minutes.' });
  }
  try {
    const data: LoginRequest = req.body;
    let result;
    try {
      result = await authService.login(data);
    } catch (e) {
      recordLoginFailure(ip, email);
      throw e;
    }
    clearLoginFailures(ip, email);
    const response: ApiResponse<any> = {
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          name: result.user.name,
          role: result.user.role,
          can_view_revenue: !!(result.user as any).can_view_revenue,
          ...leaveFlags(result.user),
        },
        token: result.token,
      },
    };
    // Fire-and-forget login log
    try {
      const repo = AppDataSource.getRepository(UserLoginLog);
      await repo.save(repo.create({ user_id: result.user.id, ip_address: req.ip || null }));
      console.log('[AUTH] Login logged for user:', result.user.id);
    } catch (e: any) {
      console.error('[AUTH] Failed to log login:', e.message);
    }

    res.json(response);
  } catch (error) {
    res.status(401).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

/**
 * GET /api/auth/me
 * Get current user profile
 */
router.get('/me', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const user = await userService.getUserById(userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    res.json({
      success: true,
      data: { id: user.id, email: user.email, name: user.name, role: user.role, can_view_revenue: !!(user as any).can_view_revenue, ...leaveFlags(user) },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * PUT /api/auth/profile
 * Update own profile (name)
 */
router.put('/profile', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const { name, language } = req.body;
    if (language !== undefined) {
      if (!LANGUAGES.includes(language)) return res.status(400).json({ success: false, error: 'Lingua non valida' });
      await AppDataSource.query(`UPDATE users SET language = $2 WHERE id::text = $1`, [userId, language]);
    }
    if (name === undefined && language !== undefined) {
      return res.json({ success: true, data: { language } });
    }
    if (!name) {
      return res.status(400).json({ success: false, error: 'Name is required' });
    }
    const user = await userService.updateUser(userId, { name });
    res.json({
      success: true,
      data: { id: user.id, email: user.email, name: user.name, role: user.role, ...leaveFlags(user) },
    });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

/**
 * PATCH /api/auth/password
 * Change own password (requires current password)
 */
router.patch('/password', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Current password and new password are required' });
    }
    // Verify current password by attempting login
    const isValid = await authService.verifyPassword(userId, currentPassword);
    if (!isValid) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect' });
    }
    await userService.changePassword(userId, newPassword);
    res.json({ success: true, message: 'Password changed successfully' });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/auth/my-areas
 * Get the current user's assigned companies and countries
 */
router.get('/my-areas', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const areas = await permissionService.getUserAreas(userId);
    res.json({ success: true, data: areas });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/auth/sidebar-menu-order
 * Get current user's sidebar menu order
 */
router.get('/sidebar-menu-order', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const user = await userService.getUserById(userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    res.json({
      success: true,
      data: (user as any).sidebar_menu_order || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * POST /api/auth/sidebar-menu-order
 * Save current user's sidebar menu order
 */
router.post('/sidebar-menu-order', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const { menuOrder } = req.body;
    if (!Array.isArray(menuOrder)) {
      return res.status(400).json({ success: false, error: 'Menu order must be an array' });
    }
    const user = await userService.updateUser(userId, { sidebar_menu_order: menuOrder as any });
    res.json({
      success: true,
      data: (user as any).sidebar_menu_order || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// Microsoft / Outlook OAuth — collega l'account per creare bozze con allegato
// ──────────────────────────────────────────────────────────────────────────


/**
 * GET /api/auth/microsoft/connect
 * Ritorna l'URL Microsoft a cui reindirizzare l'utente per autorizzare.
 */
router.get('/microsoft/connect', authMiddleware, async (req: Request, res: Response) => {
  try {
    if (!msGraph.isConfigured()) {
      return res.status(503).json({ success: false, error: 'Integrazione Microsoft non configurata sul server' });
    }
    const userId = (req.user as any)?.id;
    // state firmato e a breve scadenza: lega il callback all'utente senza cookie
    const state = jwt.sign({ id: userId, purpose: 'ms_oauth' }, getJwtSecret(), { expiresIn: '10m' });
    res.json({ success: true, data: { url: msGraph.getAuthUrl(state) } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/auth/microsoft/callback?code&state
 * Redirect dal browser dopo l'autorizzazione (NESSUN Bearer token qui).
 */
router.get('/microsoft/callback', async (req: Request, res: Response) => {
  const frontendUrl = process.env.FRONTEND_URL || 'https://visit-tracker-pi.vercel.app';
  try {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (req.query.error) {
      throw new Error(String(req.query.error_description || req.query.error));
    }
    if (!code || !state) throw new Error('Parametri OAuth mancanti');

    let userId: string;
    try {
      const decoded = jwt.verify(state, getJwtSecret()) as any;
      if (decoded.purpose !== 'ms_oauth') throw new Error('state non valido');
      userId = decoded.id;
    } catch {
      throw new Error('Sessione di collegamento scaduta, riprova');
    }

    await msGraph.exchangeCodeForUser(userId, code);
    res.redirect(`${frontendUrl}/settings?ms=connected`);
  } catch (error) {
    const msg = encodeURIComponent((error as Error).message);
    res.redirect(`${frontendUrl}/settings?ms=error&reason=${msg}`);
  }
});

/**
 * GET /api/auth/microsoft/status
 * Stato del collegamento Outlook dell'utente corrente.
 */
router.get('/microsoft/status', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    const user = await AppDataSource.getRepository(User).findOne({ where: { id: userId } });
    res.json({
      success: true,
      data: {
        connected: !!user && (await msGraph.isConnected(userId)),
        email: user?.ms_email || null,
        configured: msGraph.isConfigured(),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * POST /api/auth/microsoft/disconnect
 */
router.post('/microsoft/disconnect', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any)?.id;
    await msGraph.disconnect(userId);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

export default router;
