import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken, type AccessClaims, type PlatformRole } from '../auth/tokens.js';
import { HttpError } from './error.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AccessClaims;
  }
}

/** Requires a valid `Authorization: Bearer <access token>` header and sets `req.user`. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'unauthenticated');
  try {
    req.user = await verifyAccessToken(token);
  } catch {
    throw new HttpError(401, 'invalid_token');
  }
  next();
}

/** Allows only the listed platform roles. Use after `requireAuth`. */
export function requireRole(...roles: PlatformRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) throw new HttpError(403, 'forbidden');
    next();
  };
}

/** Platform routes (sign-up, dashboard) live on the bare domain, never on a forum host. */
export function platformOnly(req: Request, _res: Response, next: NextFunction) {
  if (req.tenant) throw new HttpError(404, 'not_found');
  next();
}
