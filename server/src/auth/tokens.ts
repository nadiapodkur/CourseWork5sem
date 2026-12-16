import { createHash, randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import { config } from '../config.js';
import { FORUM_ROLES, type ForumRole } from './roles.js';

export type PlatformRole = 'owner' | 'platform_admin';

/** Claims carried by a platform access token. */
export interface AccessClaims {
  sub: string;
  role: PlatformRole;
  emailVerified: boolean;
}

const accessKey = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
const ISSUER = 'forum-builder';
const AUDIENCE = 'platform';

/** Signs a short-lived access JWT (HS256). */
export function signAccessToken(claims: AccessClaims): Promise<string> {
  return new SignJWT({ role: claims.role, ev: claims.emailVerified })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(config.JWT_ACCESS_TTL)
    .sign(accessKey);
}

/** Verifies an access JWT and returns its claims. Throws if invalid or expired. */
export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, accessKey, {
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithms: ['HS256'],
  });
  if (typeof payload.sub !== 'string') throw new Error('missing sub');
  const role = payload.role === 'platform_admin' ? 'platform_admin' : 'owner';
  return { sub: payload.sub, role, emailVerified: payload.ev === true };
}

/** Random opaque token (refresh / email links). 32 bytes, base64url. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 of a token; this is what the database stores. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface MemberClaims {
  sub: string;
  role: ForumRole;
}

function memberAudience(tenantId: string): string {
  return `forum:${tenantId}`;
}

export function signMemberToken(tenantId: string, claims: MemberClaims): Promise<string> {
  return new SignJWT({ role: claims.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(memberAudience(tenantId))
    .setIssuedAt()
    .setExpirationTime(config.JWT_ACCESS_TTL)
    .sign(accessKey);
}

export async function verifyMemberToken(tenantId: string, token: string): Promise<MemberClaims> {
  const { payload } = await jwtVerify(token, accessKey, {
    issuer: ISSUER,
    audience: memberAudience(tenantId),
    algorithms: ['HS256'],
  });
  if (typeof payload.sub !== 'string') throw new Error('missing sub');
  const role = FORUM_ROLES.find((r) => r === payload.role);
  if (!role) throw new Error('invalid role');
  return { sub: payload.sub, role };
}
