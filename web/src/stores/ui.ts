import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '@/lib/format';

export type Theme = 'light' | 'dark';

interface UiState {
  theme: Theme;
  lang: Lang;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  assistantOpen: boolean;
  commandOpen: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setLang: (lang: Lang) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setAssistantOpen: (open: boolean) => void;
  setCommandOpen: (open: boolean) => void;
}

export function applyDocumentSettings(theme: Theme, lang: Lang) {
  const html = document.documentElement;
  html.dataset.theme = theme;
  html.lang = lang;
  html.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      lang: 'ar',
      sidebarCollapsed: false,
      mobileNavOpen: false,
      assistantOpen: false,
      commandOpen: false,
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      setLang: (lang) => set({ lang }),
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
      setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
      setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
      setCommandOpen: (commandOpen) => set({ commandOpen }),
    }),
    {
      name: 'nexa-ui',
      partialize: (s) => ({ theme: s.theme, lang: s.lang, sidebarCollapsed: s.sidebarCollapsed }),
    },
  ),
);
