import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { api, refreshSession, setAccessToken, setUnauthorizedHandler, UserProfile } from './api';

interface AuthState {
  user: UserProfile | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  can: (permission: string) => boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const clear = useCallback(() => { setAccessToken(null); setUser(null); }, []);

  useEffect(() => {
    setUnauthorizedHandler(clear);
    // Restore session from the refresh cookie on page load
    refreshSession()
      .then((u) => { if (u) setUser(u); })
      .finally(() => setLoading(false));
  }, [clear]);

  const value = useMemo<AuthState>(() => ({
    user,
    loading,
    async login(username, password) {
      const d = await api<{ accessToken: string; user: UserProfile }>('/auth/login', { method: 'POST', body: { username, password } });
      setAccessToken(d.accessToken);
      setUser(d.user);
      return d.user;
    },
    async logout() {
      try { await api('/auth/logout', { method: 'POST' }); } finally { clear(); }
    },
    can: (p) => !!user?.permissions.includes(p),
  }), [user, loading, clear]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth must be used within AuthProvider');
  return c;
}

