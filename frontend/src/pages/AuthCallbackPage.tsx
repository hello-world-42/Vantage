import { useEffect } from 'react';
import TopBar from '../components/TopBar';
import { useAuth } from '../hooks/useAuth';
import { useAuthModal } from '../hooks/useAuthModal';
import { Link, navigate } from '../router';

export default function AuthCallbackPage() {
  const { user, initializing, error: sessionError } = useAuth();
  const { openAuth } = useAuthModal();
  const error = initializing ? null : sessionError ?? (!user ? 'Google login didn’t finish. Try again.' : null);

  useEffect(() => {
    // URL fragments are no longer authentication input.
    window.history.replaceState(null, '', window.location.pathname);
    if (!initializing && user) navigate('/globe', { replace: true });
  }, [user, initializing]);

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
