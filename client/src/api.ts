/**
 * Tiny API client.
 * - Access token is kept in memory only (not localStorage) to limit XSS impact.
 * - Refresh token is an httpOnly cookie; on a 401 we refresh once and retry.
 */
export interface Section {
  id: string;
  parentId: string | null;
  title: string;
  description: string | null;
  position: number;
  visibility: 'public' | 'members' | 'staff';
  createdAt: string;
}

export interface Topic {
  id: string;
  sectionId: string;
  title: string;
  pinned: boolean;
  locked: boolean;
  author: { id: string; displayName: string };
  postCount: number;
  createdAt: string;
}

export interface Post {
  id: string;
  topicId: string;
  author: { id: string; displayName: string; role: ForumRole };
  body: string;
  quoteOf: string | null;
  createdAt: string;
  updatedAt: string;
  likes: number;
  dislikes: number;
  myReaction: 1 | -1 | null;
}

/** One page of a topic's posts (`GET /api/posts?topicId=&page=`). */
export interface PostPage {
  posts: Post[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Report {
  id: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
  reporter: { id: string; displayName: string } | null;
  post: {
    id: string;
    body: string;
    author: { id: string; displayName: string };
    topic: { id: string; title: string };
  };
}

export interface SearchHit {
  postId: string;
  topic: { id: string; title: string };
  author: { id: string; displayName: string };
  /** Plain text with matched words wrapped in ⟦ ⟧. */
  snippet: string;
  createdAt: string;
}

/** Titles carry ⟦ ⟧ around matched words, like post snippets. */
export interface SectionHit {
  id: string;
  title: string;
  description: string | null;
}

export interface TopicHit {
  id: string;
  title: string;
  section: { id: string; title: string };
  postCount: number;
}

export interface SearchPage {
  sections: SectionHit[];
  topics: TopicHit[];
  hits: SearchHit[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AuditEntry {
  id: string;
  action: string;
  actor: { id: string; displayName: string } | null;
  target: { type: string; id: string | null; displayName: string | null };
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AuditPage {
  entries: AuditEntry[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ForumStats {
  forum: { id: string; name: string; subdomain: string };
  days: number;
  totals: { members: number; topics: number; posts: number; openReports: number; bannedMembers: number };
  activity: { date: string; posts: number; members: number }[];
  topSections: { id: string; title: string; posts: number }[];
  topMembers: { id: string; displayName: string; posts: number }[];
}

export interface CatalogForum {
  name: string;
  subdomain: string;
  createdAt: string;
}

/** Forum roles, lowest first — the same order as on the server (`auth/roles.ts`). */
export const FORUM_ROLES = ['member', 'moderator', 'admin', 'owner'] as const;
export type ForumRole = (typeof FORUM_ROLES)[number];

export interface Member {
  id: string;
  email: string;
  displayName: string;
  role: ForumRole;
  /** Ban end; the ban is active while this is in the future. */
  bannedUntil: string | null;
  createdAt: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly issues?: { path: (string | number)[]; message: string }[],
  ) {
    super(code);
  }
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: 'owner' | 'platform_admin';
  emailVerified: boolean;
  createdAt: string;
}

export interface Forum {
  id: string;
  name: string;
  subdomain: string;
  planCode: 'free' | 'pro' | 'business';
  status: 'provisioning' | 'active' | 'blocked' | 'failed';
  createdAt: string;
  provisionedAt: string | null;
}

export interface SessionResponse {
  user: User;
  accessToken: string;
}

let accessToken: string | null = null;
let refreshing: Promise<SessionResponse | null> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof body.error === 'string' ? body.error : 'network_error',
      body.issues as ApiError['issues'],
    );
  }
  return body as T;
}

/** Exchanges the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<SessionResponse | null> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    .then((r) => (r.ok ? (r.json() as Promise<SessionResponse>) : null))
    .then((s) => {
      setAccessToken(s?.accessToken ?? null);
      return s;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const doFetch = () =>
    fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: {
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  let res = await doFetch();
  if (res.status === 401 && accessToken && !path.startsWith('/api/auth/')) {
    if (await refreshSession()) res = await doFetch();
  }
  return parse<T>(res);
}
