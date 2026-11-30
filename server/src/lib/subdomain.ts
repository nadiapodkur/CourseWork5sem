/** Same rule as the CHECK constraint on public.tenants.subdomain. */
export const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;

/** Names that would clash with platform hosts or confuse users. */
export const RESERVED_SUBDOMAINS = new Set([
  'www', 'api', 'app', 'admin', 'administrator', 'mail', 'smtp', 'ftp', 'static', 'assets',
  'cdn', 'docs', 'help', 'support', 'status', 'blog', 'billing', 'dashboard', 'auth', 'login',
  'signup', 'register', 'account', 'platform', 'root', 'system', 'test', 'dev', 'staging',
]);

export type SubdomainProblem = 'invalid' | 'reserved';

/** Checks format and reserved names (uniqueness is checked against the database separately). */
export function checkSubdomainFormat(subdomain: string): SubdomainProblem | null {
  if (!SUBDOMAIN_RE.test(subdomain)) return 'invalid';
  if (RESERVED_SUBDOMAINS.has(subdomain)) return 'reserved';
  return null;
}
