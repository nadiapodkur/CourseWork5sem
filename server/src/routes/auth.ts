import { Router, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import type { Mailer } from '../lib/mailer.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import * as auth from '../services/auth.js';

/** Refresh token lives in an httpOnly cookie scoped to the auth endpoints only. */
export const REFRESH_COOKIE = 'rt';
const COOKIE_PATH = '/api/auth';

const Email = z.string().trim().email().max(254);
const Password = z.string().min(8, 'min_8').max(128);

const RegisterBody = z.object({
  email: Email,
  password: Password,
  displayName: z.string().trim().min(1).max(60),
});
const LoginBody = z.object({ email: Email, password: z.string().min(1).max(128) });
const TokenBody = z.object({ token: z.string().min(1).max(200) });
const ForgotBody = z.object({ email: Email });
const ResetBody = z.object({ token: z.string().min(1).max(200), password: Password });

function setRefreshCookie(res: Response, session: auth.Session) {
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'strict',
    path: COOKIE_PATH,
    expires: session.refreshExpiresAt,
  });
}

function sessionBody(session: auth.Session) {
  return { user: session.user, accessToken: session.accessToken };
}

/** Platform account endpoints: /api/auth/* */
export function createAuthRouter(mailer: Mailer) {
  const router = Router();

  // Stricter limit for credential endpoints (brute-force protection).
  const credentialLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: config.NODE_ENV === 'test' ? 1_000 : 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'too_many_requests' },
  });

  router.post('/register', credentialLimit, async (req, res) => {
    const body = RegisterBody.parse(req.body);
    const session = await auth.register(mailer, body);
    setRefreshCookie(res, session);
    res.status(201).json(sessionBody(session));
  });

  router.post('/login', credentialLimit, async (req, res) => {
    const session = await auth.login(LoginBody.parse(req.body));
    setRefreshCookie(res, session);
    res.json(sessionBody(session));
  });

  router.post('/refresh', async (req, res) => {
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    if (typeof token !== 'string') throw new HttpError(401, 'invalid_refresh_token');
    try {
      const session = await auth.refresh(token);
      setRefreshCookie(res, session);
      res.json(sessionBody(session));
    } catch (err) {
      res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
      throw err;
    }
  });

  router.post('/logout', async (req, res) => {
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    if (typeof token === 'string') await auth.logout(token);
    res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    res.json({ user: await auth.getUser(req.user!.sub) });
  });

  router.post('/verify-email', async (req, res) => {
    await auth.verifyEmail(TokenBody.parse(req.body).token);
    res.status(204).end();
  });

  router.post('/resend-verification', credentialLimit, requireAuth, async (req, res) => {
    await auth.resendVerification(mailer, req.user!.sub);
    res.status(204).end();
  });

  router.post('/forgot-password', credentialLimit, async (req, res) => {
    await auth.requestPasswordReset(mailer, ForgotBody.parse(req.body).email);
    res.status(204).end();
  });

  router.post('/reset-password', credentialLimit, async (req, res) => {
    const { token, password } = ResetBody.parse(req.body);
    await auth.resetPassword(token, password);
    res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
    res.status(204).end();
  });

  return router;
}
