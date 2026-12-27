import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '@/lib/format';

export type Theme = 'light' | 'dark';

interface UiState {
  theme: Theme;
  lang: Lang;
  assistantOpen: boolean;
  commandOpen: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setLang: (lang: Lang) => void;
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
      theme: 'dark', // the brand's own look; light is one click away
      lang: 'ar',
      assistantOpen: false,
      commandOpen: false,
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      setLang: (lang) => set({ lang }),
      setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
      setCommandOpen: (commandOpen) => set({ commandOpen }),
    }),
    {
      name: 'minta-ui',
      partialize: (s) => ({ theme: s.theme, lang: s.lang }),
    },
  ),
);
