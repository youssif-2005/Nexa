import { Outlet } from 'react-router-dom';
import { Languages, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/stores/ui';
import { Button } from '@/components/ui/Button';
import { Logo } from '@/components/layout/Logo';

/** Minimal frame for auth, onboarding and 404 pages (the marketing pages use MarketingLayout). */
export function PublicLayout() {
  const { t, i18n } = useTranslation();
  const { theme, toggleTheme, setLang } = useUiStore();
  const lang = i18n.language;
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex h-[var(--topbar-height)] items-center justify-between border-b border-border bg-surface px-4 sm:px-6">
        <Logo to="/" />
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label={t('topbar.switchLanguageLabel')}>
            <Languages className="size-4" aria-hidden />
            <span lang={lang === 'ar' ? 'en' : 'ar'}>{t('topbar.switchLanguage')}</span>
          </Button>
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={t(theme === 'dark' ? 'topbar.themeToLight' : 'topbar.themeToDark')}>
            {theme === 'dark' ? <Sun className="size-5" aria-hidden /> : <Moon className="size-5" aria-hidden />}
          </Button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <Outlet />
      </main>
    </div>
  );
}
