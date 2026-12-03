// Who is signed in. The session itself is an HttpOnly cookie set by the backend (SPEC 3.7):
// JavaScript never sees the login token, it only learns *who* is signed in from
// GET /api/auth/session. Modelled on Hussain's version on feature/vantage-final-testing.
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, exchangeLegacySession, getSession, logout as endServerSession } from '../api/client';
import type { AuthUser } from '../types';

export interface AuthContextValue {
  /** The signed-in user, or null for a guest. */
  user: AuthUser | null;
  /** True until the first session check finishes; don't treat the visitor as a guest yet. */
  initializing: boolean;
  /** Set after a successful login (the backend has already set the cookie). */
  login: (user: AuthUser) => void;
  /** Asks the server to clear the session cookie. Rejects if the server can't be reached. */
  logout: () => Promise<void>;
  /** Forget the user locally after the API answers 401 (session expired or account deleted). */
  invalidateSession: () => void;
  /** Replace the user after a profile change. */
  updateUser: (user: AuthUser) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

/** Where earlier builds of this branch kept the token. Read once to move it into a cookie, then removed. */
const LEGACY_STORAGE_KEY = 'vantage.auth';

function readLegacy(): string | null {
  try {
    return localStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function clearLegacy() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

function legacyToken(raw: string | null): string | null {
  if (!raw || raw.length > 16_384) return null;
  try {
    const token: unknown = (JSON.parse(raw) as { token?: unknown })?.token;
    return typeof token === 'string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) ? token : null;
  } catch {
    return null;
  }
}

const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  // Bumped by every login/logout, so a slow startup check can't overwrite a newer state.
  const revision = useRef(0);

  // On startup: restore the cookie session; if there is none but an old stored token exists,
  // swap it for a cookie once (POST /api/auth/session), then forget the stored token either way.
  useEffect(() => {
    const controller = new AbortController();
    const started = revision.current;
    const current = () => !controller.signal.aborted && started === revision.current;

    (async () => {
      try {
        try {
          const session = await getSession(controller.signal);
          if (current()) setUser(session.user);
          clearLegacy();
          return;
        } catch (error) {
          if (!isUnauthorized(error)) throw error;
        }
        const token = legacyToken(readLegacy());
        clearLegacy();
        if (!token || !current()) return;
        try {
          await exchangeLegacySession(token, controller.signal);
          const session = await getSession(controller.signal);
          if (current()) setUser(session.user);
        } catch (error) {
          if (!isUnauthorized(error)) throw error;
        }
      } catch {
        // Server unreachable: start as a guest. Logging in again works once it's back.
      } finally {
        if (current()) setInitializing(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const login = useCallback((next: AuthUser) => {
    revision.current += 1;
    clearLegacy();
    setUser(next);
    setInitializing(false);
  }, []);

  const invalidateSession = useCallback(() => {
    revision.current += 1;
    setUser(null);
    setInitializing(false);
  }, []);

  const logout = useCallback(async () => {
    await endServerSession();
    clearLegacy();
    invalidateSession();
  }, [invalidateSession]);

  const updateUser = useCallback((next: AuthUser) => setUser((current) => (current ? next : current)), []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, initializing, login, logout, invalidateSession, updateUser }),
    [user, initializing, login, logout, invalidateSession, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
