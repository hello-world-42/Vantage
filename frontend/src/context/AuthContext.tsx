import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, exchangeLegacySession, getSession, logout as endSession } from '../api/client';
import type { AuthUser } from '../types';

export interface AuthContextValue {
  user: AuthUser | null;
  initializing: boolean;
  error: string | null;
  login: (user: AuthUser) => void;
  logout: () => Promise<void>;
  invalidateSession: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

const LEGACY_STORAGE_KEY = 'vantage.auth';

function legacyValue(): string | null {
  try { return localStorage.getItem(LEGACY_STORAGE_KEY); } catch { return null; }
}

function clearLegacyValue(value: string | null) {
  try {
    if (value !== null && legacyValue() === value) localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch { /* storage may be unavailable */ }
}

function legacyJwt(value: string | null): string | null {
  if (!value || value.length > 16_384) return null;
  try {
    const token: unknown = JSON.parse(value)?.token;
    return typeof token === 'string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) ? token : null;
  } catch { return null; }
}

function unauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}


export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A late bootstrap response must not overwrite a newer login/logout.
  const revision = useRef(0);

  const invalidateSession = useCallback(() => {
    revision.current += 1;
    setUser(null);
    setInitializing(false);
    setError(null);
  }, []);

  const login = useCallback((verifiedUser: AuthUser) => {
    revision.current += 1;
    clearLegacyValue(legacyValue());
    setUser(verifiedUser);
    setInitializing(false);
    setError(null);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const current = revision.current;
    const stillCurrent = () => !controller.signal.aborted && current === revision.current;
    const cached = legacyValue();

    async function restore() {
      try {
        let session;
        try {
          session = await getSession(controller.signal);
        } catch (failure) {
          if (!unauthorized(failure)) throw failure;
          if (!stillCurrent()) return;
          const token = legacyJwt(cached);
          if (!token) { clearLegacyValue(cached); return; }
          try {
            await exchangeLegacySession(token, controller.signal);
          } catch (exchangeFailure) {
            if (!unauthorized(exchangeFailure)) throw exchangeFailure;
            if (stillCurrent()) clearLegacyValue(cached);
            return;
          }
          if (!stillCurrent()) return;
          // Establish identity from the cookie, including when the browser rejected Set-Cookie.
          session = await getSession(controller.signal);
        }
        if (!stillCurrent()) return;
        clearLegacyValue(cached);
        setUser(session.user);
      } catch {
        if (stillCurrent()) setError('Couldn’t restore your session. Reload to try again.');
      } finally {
        if (stillCurrent()) setInitializing(false);
      }
    }

    void restore();
    return () => controller.abort();
  }, []);

  const logout = useCallback(async () => {
    revision.current += 1;
    try {
      await endSession();
      clearLegacyValue(legacyValue());
      invalidateSession();
    } catch {
      setError('Couldn’t log out. Please try again.');
    }
  }, [invalidateSession]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, initializing, error, login, logout, invalidateSession }),
    [user, initializing, error, login, logout, invalidateSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
