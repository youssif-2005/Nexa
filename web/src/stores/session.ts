import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { queryClient } from '@/app/queryClient';

/**
 * Session state for the route guards. The real session is an httpOnly cookie set by the backend;
 * this store only remembers who is signed in and whether onboarding is done (both come from the API).
 */
interface SessionState {
  userId: string | null;
  onboardingComplete: boolean;
  signIn: (userId: string) => void;
  signOut: () => void;
  setOnboardingComplete: (done: boolean) => void;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      userId: null,
      onboardingComplete: false,
      // Cached server data belongs to the previous account, so it is dropped on every account change.
      signIn: (userId) => {
        queryClient.clear();
        set({ userId });
      },
      signOut: () => {
        // Ends the server session too (clears the httpOnly cookies). Safe to call when already signed out.
        void fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'nexa' } }).catch(() => undefined);
        queryClient.clear();
        set({ userId: null, onboardingComplete: false });
      },
      setOnboardingComplete: (onboardingComplete) => set({ onboardingComplete }),
    }),
    { name: 'nexa-session' },
  ),
);
