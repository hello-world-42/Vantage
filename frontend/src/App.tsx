import { lazy, Suspense, useEffect } from 'react';
import type { ComponentType } from 'react';
import AuthCallbackPage from './pages/AuthCallbackPage';
import LandingPage from './pages/LandingPage';
import ProfilePage from './pages/ProfilePage';
import { navigate, usePathname } from './router';

// Mapbox is only needed after entering the globe, not for landing/profile/auth.
const GlobePage = lazy(() => import('./pages/GlobePage'));

const ROUTES: Record<string, ComponentType> = {
  '/': LandingPage,
  '/globe': GlobePage,
  '/auth/callback': AuthCallbackPage,
  '/profile': ProfilePage,
};

export default function App() {
  const path = usePathname();
  const Page = ROUTES[path];

  // Unknown paths go to the landing page.
  useEffect(() => {
    if (!Page) navigate('/', { replace: true });
  }, [Page]);

  return Page ? (
    <Suspense fallback={<div role="status" className="grid min-h-dvh place-items-center bg-vt-page text-slate-300">Loading globe…</div>}>
      <Page />
    </Suspense>
  ) : null;
}
