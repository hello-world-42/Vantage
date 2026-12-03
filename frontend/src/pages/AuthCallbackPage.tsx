import { useEffect, useRef, useState } from 'react';
import TopBar from '../components/TopBar';
import { useAuth } from '../hooks/useAuth';
import { useAuthModal } from '../hooks/useAuthModal';
import { Link, navigate } from '../router';

/*
 * Where a failed Google login lands: /auth/callback#error=<code>. A successful Google login sets
 * the session cookie and goes straight to CLIENT_URL (SPEC 3.7); if someone opens this page while
 * signed in, it just continues to the globe. No token ever travels in the URL.
 */

const ERROR_MESSAGES: Record<string, string> = {
  conflict: 'An account with this email already exists. Log in with your email and password instead.',
  failed: 'Google didn’t confirm your account (or the sign-in was cancelled). Try again.',
  state: 'The login link expired or was opened in another browser. Try again.',
};
const GENERIC_ERROR = 'Google login didn’t finish. Try again.';

export default function AuthCallbackPage() {
  const { user, initializing } = useAuth();
  const { openAuth } = useAuthModal();
  const errorCode = useRef<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  // Read the error code once, then clear the fragment from the address bar.
  if (errorCode.current === undefined) {
    errorCode.current = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('error');
  }

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    if (errorCode.current) {
      setError(ERROR_MESSAGES[errorCode.current] ?? GENERIC_ERROR);
      return;
    }
    if (initializing) return;
    if (user) navigate('/globe', { replace: true });
    else setError(GENERIC_ERROR);
  }, [initializing, user]);

  return (
    <div className="flex min-h-dvh flex-col bg-vt-page text-slate-100">
      <TopBar />
      <main className="grid flex-1 place-items-center p-4">
        {error ? (
          <div role="alert" className="w-full max-w-sm rounded-2xl border border-white/10 bg-vt-bar p-6">
            <h1 className="m-0 text-lg font-semibold text-white">Couldn’t log you in</h1>
            <p className="m-0 mt-2 text-sm leading-relaxed text-vt-muted">{error}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="rounded-lg bg-vt-action px-4 py-2 text-sm font-semibold text-white hover:bg-vt-action-hover"
              >
                Try again
              </button>
              <Link to="/globe" className="rounded-lg bg-vt-field px-4 py-2 text-sm text-white no-underline hover:bg-[#474747]">
                Go to the globe
              </Link>
            </div>
          </div>
        ) : (
          <p role="status" className="m-0 text-sm text-vt-muted">
            Logging you in…
          </p>
        )}
      </main>
    </div>
  );
}
