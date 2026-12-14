import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, refreshSession, setAccessToken, setApiHandlers } from '../api/client';
import type { Me } from '../api/types';

type Status = 'loading' | 'anonymous' | 'authenticated';

interface AuthValue {
  status: Status;
  user: Me | null;
  login: (email: string, password: string) => Promise<Me>;
  completePasswordChange: (accessToken: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (...codes: string[]) => boolean;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<Me | null>(null);
  const qc = useQueryClient();

  const loadMe = useCallback(async () => {
    const { data } = await api.get<Me>('/auth/me');
    setUser(data);
    setStatus('authenticated');
    return data;
  }, []);

  const clear = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus('anonymous');
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setApiHandlers({
      onSessionExpired: clear,
      onPasswordChangeRequired: () => setUser((u) => (u ? { ...u, mustChangePassword: true } : u)),
    });
  }, [clear]);

  // Restore the session after a page reload using the httpOnly refresh cookie.
  useEffect(() => {
    let alive = true;
    refreshSession()
      .then(async () => {
        if (alive) await loadMe();
      })
      .catch(() => {
        if (alive) setStatus('anonymous');
      });
    return () => {
      alive = false;
    };
  }, [loadMe]);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      login: async (email, password) => {
        const { data } = await api.post<{ accessToken: string }>('/auth/login', { email, password });
        setAccessToken(data.accessToken);
        return loadMe();
      },
      completePasswordChange: async (token) => {
        setAccessToken(token);
        await loadMe();
      },
      logout: async () => {
        try {
          await api.post('/auth/logout');
        } finally {
          clear();
        }
      },
      can: (...codes) => !!user && codes.every((c) => user.permissions.includes(c)),
    }),
    [status, user, loadMe, clear],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
