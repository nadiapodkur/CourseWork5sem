import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { hashToken, randomToken, signAccessToken, verifyAccessToken } from '../src/auth/tokens.js';
import { assertTenantSchema, tenantSchemaName } from '../src/db/tenant.js';
import { parseDuration } from '../src/lib/duration.js';
import { checkSubdomainFormat } from '../src/lib/subdomain.js';
import { subdomainFromHost } from '../src/middleware/tenant.js';

describe('parseDuration', () => {
  it('parses supported units', () => {
    expect(parseDuration('30s')).toBe(30_000);
    expect(parseDuration('15m')).toBe(900_000);
    expect(parseDuration('2h')).toBe(7_200_000);
    expect(parseDuration('30d')).toBe(2_592_000_000);
  });
  it('rejects anything else', () => {
    expect(() => parseDuration('15')).toThrow();
    expect(() => parseDuration('1w')).toThrow();
  });
});

describe('subdomainFromHost', () => {
  it('extracts a single-label subdomain', () => {
    expect(subdomainFromHost('demo.localhost:4000', 'localhost')).toBe('demo');
    expect(subdomainFromHost('Demo.Example.com', 'example.com')).toBe('demo');
  });
  it('returns null for the bare domain, nested labels and other hosts', () => {
    expect(subdomainFromHost('localhost:4000', 'localhost')).toBeNull();
    expect(subdomainFromHost('a.b.example.com', 'example.com')).toBeNull();
    expect(subdomainFromHost('evil-example.com', 'example.com')).toBeNull();
    expect(subdomainFromHost(undefined, 'example.com')).toBeNull();
  });
});

describe('checkSubdomainFormat', () => {
  it.each(['abc', 'my-forum', 'a1b2', 'x'.repeat(32)])('accepts %s', (s) => {
    expect(checkSubdomainFormat(s)).toBeNull();
  });
  it.each(['ab', '-abc', 'abc-', 'ABC', 'my_forum', 'фoрум', 'x'.repeat(33)])('rejects %s', (s) => {
    expect(checkSubdomainFormat(s)).toBe('invalid');
  });
  it('rejects reserved names', () => {
    expect(checkSubdomainFormat('admin')).toBe('reserved');
    expect(checkSubdomainFormat('www')).toBe('reserved');
  });
});

describe('tenant schema names', () => {
  it('builds a safe name from a uuid', () => {
    expect(tenantSchemaName('35B96687-79b9-460d-a365-77649ae6198f')).toBe(
      'tenant_35b96687_79b9_460d_a365_77649ae6198f',
    );
  });
  it('refuses anything that could break out of the identifier', () => {
    expect(() => assertTenantSchema('public')).toThrow();
    expect(() => assertTenantSchema('tenant_a"; DROP SCHEMA public; --')).toThrow();
  });
});

describe('passwords', () => {
  it('hashes with bcrypt and verifies', async () => {
    const hash = await hashPassword('secret123');
    expect(hash).toMatch(/^\$2[aby]\$12\$/);
    expect(await verifyPassword('secret123', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });
  it('never accepts an unknown user', async () => {
    expect(await verifyPassword('timing-equaliser', null)).toBe(false);
  });
});

describe('tokens', () => {
  it('signs and verifies access tokens', async () => {
    const token = await signAccessToken({ sub: 'u1', role: 'owner', emailVerified: true });
    expect(await verifyAccessToken(token)).toEqual({ sub: 'u1', role: 'owner', emailVerified: true });
  });
  it('rejects tampered tokens', async () => {
    const token = await signAccessToken({ sub: 'u1', role: 'owner', emailVerified: false });
    const [h, p, s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'u1', role: 'platform_admin' })).toString('base64url');
    await expect(verifyAccessToken(`${h}.${forged}.${s}`)).rejects.toThrow();
    expect(p).toBeTruthy();
  });
  it('random tokens are unique and hashes are stable', () => {
    const a = randomToken();
    expect(a).not.toBe(randomToken());
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).toHaveLength(64);
  });
});
