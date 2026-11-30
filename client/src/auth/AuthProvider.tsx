import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, refreshSession, setAccessToken, type SessionResponse, type User } from '../api';

interface AuthValue {
  /** `undefined` while the initial session check runs, `null` when signed out. */
  user: User | null | undefined;
  login: (email: string, password: string) => Promise<void>;
  register: (displayName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reloadUser: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Keeps the signed-in platform user; restores the session from the refresh cookie on load. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    void refreshSession().then((s) => setUser(s?.user ?? null));
  }, []);

  const applySession = useCallback((s: SessionResponse) => {
    setAccessToken(s.accessToken);
    setUser(s.user);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      login: async (email, password) => {
        applySession(await api<SessionResponse>('/api/auth/login', { method: 'POST', body: { email, password } }));
      },
      register: async (displayName, email, password) => {
        applySession(
          await api<SessionResponse>('/api/auth/register', {
            method: 'POST',
            body: { displayName, email, password },
          }),
        );
      },
      logout: async () => {
        await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
        setAccessToken(null);
        setUser(null);
      },
      reloadUser: async () => {
        // Refresh so the new access token carries the latest claims (e.g. email verified).
        const s = await refreshSession();
        setUser(s?.user ?? null);
      },
    }),
    [user, applySession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
