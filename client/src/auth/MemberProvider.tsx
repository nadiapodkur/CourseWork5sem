import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, FORUM_ROLES, setAccessToken, type ForumRole, type Member } from '../api';

interface MemberSession {
  member: Member;
  token: string;
}

interface MemberValue {
  member: Member | null | undefined;
  login: (email: string, password: string) => Promise<void>;
  register: (displayName: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const MemberContext = createContext<MemberValue | null>(null);

const TOKEN_KEY = 'memberToken';

function saveToken(token: string | null) {
  setAccessToken(token);
  try {
    if(token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch { }
}

function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function MemberProvider({ children }: { children: ReactNode }) {
  const [member, setMember] = useState<Member | null | undefined>(undefined);

  useEffect(() => {
    const token = getToken();
    if(!token) {
      setMember(null);
      return;
    }
    setAccessToken(token);
    api<{ member: Member }>('/api/members/me')
      .then((r) => {
        setMember(r.member);
      })
      .catch(() => {
        saveToken(null);
        setMember(null);
      });
  }, []);

  const value = useMemo<MemberValue>(() => {
    const apply = (s: MemberSession) => {
      saveToken(s.token);
      setMember(s.member);
    };
    return {
      member,
      login: async (email, password) => {
        apply(await api<MemberSession>('/api/members/login', { method: 'POST', body: { email, password }}));
      },
      register: async (displayName, email, password) => {
        apply(await api<MemberSession>('/api/members/register', { method: 'POST', body: { displayName, email, password }}));
      },
      logout: () => {
        saveToken(null);
        setMember(null);
      }
    };
  }, [member]);

  return (<MemberContext.Provider value={value}>{children}</MemberContext.Provider>);
}

export function useMember() {
  const ctx = useContext(MemberContext);
  if(!ctx) {
    throw new Error('useMember must be used inside <MemberProvider>');
  }
  return ctx;
}

export function canManageForum(member: Member | null | undefined): boolean {
  return member?.role === 'admin' || member?.role === 'owner';
}

/** Mirrors `hasForumRole(role, 'moderator')`: pin and lock topics, edit or delete posts of lower roles. */
export function canModerate(member: Member | null | undefined): boolean {
  return member?.role === 'moderator' || canManageForum(member);
}

/** Mirrors the server's `outranks`: you may act only on roles strictly below yours. */
export function outranks(actor: ForumRole, target: ForumRole): boolean {
  return FORUM_ROLES.indexOf(actor) > FORUM_ROLES.indexOf(target);
}
