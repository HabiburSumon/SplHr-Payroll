import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

/**
 * The access token lives in memory only (never localStorage), so XSS cannot read it.
 * The refresh token is an httpOnly SameSite=Strict cookie managed by the API.
 */
let accessToken: string | null = null;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};

type Handlers = { onSessionExpired: () => void; onPasswordChangeRequired: () => void };
let handlers: Handlers = { onSessionExpired: () => {}, onPasswordChangeRequired: () => {} };
export const setApiHandlers = (h: Handlers) => {
  handlers = h;
};

export const api = axios.create({ baseURL: '/api', withCredentials: true, timeout: 30_000 });

api.interceptors.request.use((cfg) => {
  if (accessToken) cfg.headers.set('Authorization', `Bearer ${accessToken}`);
  return cfg;
});

let refreshing: Promise<string> | null = null;

/** Single-flight: concurrent 401s share one refresh call (rotating tokens would otherwise race). */
export function refreshSession(): Promise<string> {
  refreshing ??= axios
    .post<{ accessToken: string }>('/api/auth/refresh', null, { withCredentials: true })
    .then((r) => {
      accessToken = r.data.accessToken;
      return accessToken;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

api.interceptors.response.use(
  (r) => r,
  async (error: AxiosError<{ code?: string }>) => {
    const cfg = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
    if (error.response?.status === 403 && error.response.data?.code === 'PASSWORD_CHANGE_REQUIRED') {
      handlers.onPasswordChangeRequired();
    }
    const isAuthCall = cfg?.url && AUTH_PATHS.some((p) => cfg.url!.endsWith(p));
    if (error.response?.status === 401 && cfg && !cfg._retried && !isAuthCall) {
      cfg._retried = true;
      try {
        await refreshSession();
        return api(cfg);
      } catch {
        accessToken = null;
        handlers.onSessionExpired();
      }
    }
    return Promise.reject(error);
  },
);

/** Turns any thrown value into a message that is safe to show a person. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    if (!err.response) return 'Cannot reach the server. Check your connection and try again.';
    const m = (err.response.data as { message?: string | string[] } | undefined)?.message;
    if (Array.isArray(m)) return m.join('. ');
    if (typeof m === 'string' && m) return m;
    if (err.response.status === 429) return 'Too many requests. Please wait a moment.';
    if (err.response.status === 403) return 'You do not have permission to do that.';
  }
  return fallback;
}

export function errorCode(err: unknown): string | undefined {
  return axios.isAxiosError(err) ? (err.response?.data as { code?: string } | undefined)?.code : undefined;
}
