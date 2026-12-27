import { Outlet } from 'react-router-dom';
import { CalendarHeart, Check, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Logo } from '@/components/layout/Logo';
import { SettingsButtons } from '@/features/marketing/MarketingLayout';

/** Brand side of the split layout (hidden below 1024px). */
function AuthVisual() {
  const { t } = useTranslation();
  const points = ['brand', 'arabic', 'approval'];
  return (
    <aside className="hidden flex-col justify-center bg-aurora gap-8 border-s border-border bg-surface p-12 lg:flex">
      <div className="max-w-md">
        <h2 className="font-heading text-3xl font-bold leading-tight text-foreground">{t('auth.visual.title')}</h2>
        <p className="mt-3 text-lg text-muted-foreground">{t('auth.visual.body')}</p>
        <ul className="mt-8 flex flex-col gap-4">
          {points.map((key) => (
            <li key={key} className="flex items-center gap-3 text-foreground">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ai text-on-ai">
                <Check className="size-4" aria-hidden />
              </span>
              {t(`auth.visual.points.${key}`)}
            </li>
          ))}
        </ul>
      </div>
      <div aria-hidden className="max-w-md rounded-xl border border-border bg-surface p-5 shadow-lg">
        <p className="flex items-center gap-2 text-sm font-semibold text-accent-text">
          <Sparkles className="size-4" />
          {t('auth.visual.previewTitle')}
        </p>
        <p className="mt-3 flex items-center gap-3 font-medium text-foreground">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text">
            <CalendarHeart className="size-5" />
          </span>
          {t('auth.visual.previewBody')}
        </p>
      </div>
    </aside>
  );
}

/** Split layout for login, sign up and forgot password: form on the inline-start side. */
export function AuthLayout() {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-2">
      <div className="flex flex-col">
        <header className="flex h-[var(--topbar-height)] items-center justify-between gap-2 px-4 sm:px-6">
          <Logo to="/" />
          <div className="flex items-center gap-1">
            <SettingsButtons />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="flex flex-1 items-start justify-center px-4 py-8 outline-none sm:px-6 md:items-center md:py-12">
          <div className="w-full max-w-[400px]">
            <Outlet />
          </div>
        </main>
      </div>
      <AuthVisual />
    </div>
  );
}
