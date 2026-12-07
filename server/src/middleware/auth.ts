import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './error.js';
import { hasForumRole, type ForumRole } from '../auth/roles.js';
import {
  verifyAccessToken,
  verifyMemberToken,
  type AccessClaims,
  type PlatformRole,
  type MemberClaims,
} from '../auth/tokens.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AccessClaims;
    member?: MemberClaims;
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

function bearerToken(req: Request ): string | null {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7) : null;
}

export async function loadMember(req: Request, _res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if(!token || !req.tenant) return next();
  try {
    req.member = await verifyMemberToken(req.tenant.id, token);
  } catch {
    throw new HttpError(401, 'invalid_token');
  }
  next();
}

export function requireForumRole(min: ForumRole) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.member) throw new HttpError(401, 'unauthenticated');
    if(!hasForumRole(req.member.role, min)) throw new HttpError(403, 'forbidden');
    next();
  };
}
