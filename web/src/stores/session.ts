import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { queryClient } from '@/app/queryClient';

/** Mock session. Replaced by the real auth API later (see api/client.ts). */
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
        queryClient.clear();
        set({ userId: null, onboardingComplete: false });
      },
      setOnboardingComplete: (onboardingComplete) => set({ onboardingComplete }),
    }),
    { name: 'nexa-session' },
  ),
);
