/**
 * One SPA, two modes: the platform (localhost) and a forum (demo.localhost).
 * The mode is picked from the address bar, the same way the server picks the
 * tenant from the Host header.
 */
const BASE_DOMAIN = import.meta.env.VITE_BASE_DOMAIN ?? 'localhost';

/** `demo.localhost` -> `demo`; `localhost` -> null (platform). */
export function forumSubdomain(hostname: string = window.location.hostname): string | null {
  const host = hostname.toLowerCase();
  const suffix = `.${BASE_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const sub = host.slice(0, -suffix.length);
  return sub && !sub.includes('.') && sub !== 'www' ? sub : null;
}
