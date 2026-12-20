import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useSessionStore } from '@/stores/session';

/** Signed-out visitors go to /login, then back to the page they wanted. */
export function RequireAuth() {
  const userId = useSessionStore((s) => s.userId);
  const location = useLocation();
  if (!userId) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Signed-in users who haven't finished the required onboarding steps go to /onboarding. */
export function RequireOnboarding() {
  const done = useSessionStore((s) => s.onboardingComplete);
  if (!done) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

/** Signed-in users opening /login or /signup go to the app. */
export function RedirectIfAuthed() {
  const userId = useSessionStore((s) => s.userId);
  const location = useLocation();
  // After signing in, go back to the page that sent the visitor to /login.
  const from = (location.state as { from?: string } | null)?.from;
  if (userId) return <Navigate to={from ?? '/app'} replace />;
  return <Outlet />;
}
