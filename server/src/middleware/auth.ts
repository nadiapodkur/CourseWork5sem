import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './error.js';
import { getMemberStatus } from '../services/members.js';
import { hasForumRole, type ForumRole } from '../auth/roles.js';
import {
  verifyAccessToken,
  verifyMemberToken,
  type AccessClaims,
  type PlatformRole,
  type MemberClaims,
} from '../auth/tokens.js';

/** The signed-in forum member: identity from the token, role and ban state from the database. */
export interface ForumMember extends MemberClaims {
  banned: boolean;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AccessClaims;
    member?: ForumMember;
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

/**
 * Optional member sign-in for forum routes: guests pass through, a bad token is 401.
 * The token only proves *who* the member is. Role and ban state are re-read from the
 * database, so a ban or a role change applies at once, not when the token expires.
 */
export async function loadMember(req: Request, _res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (!token || !req.tenant) return next();
  let claims: MemberClaims;
  try {
    claims = await verifyMemberToken(req.tenant.id, token);
  } catch {
    throw new HttpError(401, 'invalid_token');
  }
  const status = await getMemberStatus(req.tenant.schemaName, claims.sub);
  if (!status) throw new HttpError(401, 'invalid_token'); // member no longer exists
  req.member = { sub: claims.sub, role: status.role, banned: status.banned };
  next();
}

export function requireForumRole(min: ForumRole) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.member) throw new HttpError(401, 'unauthenticated');
    // Banned members can still read as guests, but every action needing sign-in is refused.
    if (req.member.banned) throw new HttpError(403, 'banned');
    if (!hasForumRole(req.member.role, min)) throw new HttpError(403, 'forbidden');
    next();
  };
}
