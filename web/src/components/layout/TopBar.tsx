import { useMemo } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Bell, Coins, Headset, Languages, LogOut, Menu, Moon, Search, Settings, Sun, User } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCredits, useMe, useNotifications } from '@/api/hooks';
import { formatDate, formatNumber, type Lang } from '@/lib/format';
import { useSessionStore } from '@/stores/session';
import { useUiStore } from '@/stores/ui';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { Tooltip } from '@/components/ui/Tooltip';
import { NotificationsPanel } from './NotificationsPanel';

export function TopBar() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const navigate = useNavigate();
  const { theme, toggleTheme, setLang, setMobileNavOpen, setCommandOpen } = useUiStore();
  const signOut = useSessionStore((s) => s.signOut);
  const { data: me } = useMe();
  const { data: credits } = useCredits();
  const { data: notifications } = useNotifications();
  const unread = useMemo(() => notifications?.filter((n) => !n.read).length ?? 0, [notifications]);
  const left = credits ? credits.total - credits.used : 0;

  return (
    <header className="sticky top-0 z-[var(--z-sticky)] flex h-[var(--topbar-height)] items-center gap-2 border-b border-border bg-surface px-3 sm:px-5">
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('a11y.openMenu')} onClick={() => setMobileNavOpen(true)}>
        <Menu className="size-5" aria-hidden />
      </Button>

      <button
        type="button"
        onClick={() => setCommandOpen(true)}
        className="transition-ui flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-background px-3 text-muted-foreground hover:border-border-strong sm:max-w-sm"
        aria-keyshortcuts="Control+K"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate text-sm">{t('topbar.searchPlaceholder')}</span>
        <kbd className="ltr-run ms-auto hidden rounded-sm border border-border px-1.5 font-mono text-xs sm:inline">{t('topbar.searchShortcut')}</kbd>
      </button>

      <div className="ms-auto flex items-center gap-1">
        {credits && (
          <Tooltip
            content={t('topbar.creditsTooltip', {
              left: formatNumber(left, lang),
              total: formatNumber(credits.total, lang),
              date: formatDate(credits.renewsAt, lang, { day: 'numeric', month: 'long' }),
            })}
          >
            <button
              type="button"
              onClick={() => navigate('/app/settings?tab=billing')}
              className="transition-ui hidden h-10 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-sm font-medium text-accent-text hover:brightness-95 md:flex"
            >
              <Coins className="size-4" aria-hidden />
              <span className="tabular">{t('topbar.credits', { left: formatNumber(left, lang) })}</span>
            </button>
          </Tooltip>
        )}

        <Tooltip content={t('nav.support')}>
          <Button variant="ghost" size="icon" className="hidden md:inline-flex" aria-label={t('nav.support')} onClick={() => navigate('/app/support')}>
            <Headset className="size-5" aria-hidden />
          </Button>
        </Tooltip>

        <Popover.Root>
          <Popover.Trigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative"
              aria-label={unread ? `${t('a11y.notifications')}, ${t('a11y.unreadCount', { count: unread })}` : t('a11y.notifications')}
            >
              <Bell className="size-5" aria-hidden />
              {unread > 0 && (
                <span className="tabular absolute end-1.5 top-1.5 grid min-w-4.5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold leading-4.5 text-on-danger" aria-hidden>
                  {formatNumber(unread, lang)}
                </span>
              )}
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="end" sideOffset={8} className="z-[var(--z-popover)] w-[min(24rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-surface shadow-lg">
              <NotificationsPanel />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label={t('topbar.switchLanguageLabel')}>
          <Languages className="size-4" aria-hidden />
          <span lang={lang === 'ar' ? 'en' : 'ar'}>{t('topbar.switchLanguage')}</span>
        </Button>

        <Tooltip content={t(theme === 'dark' ? 'topbar.themeToLight' : 'topbar.themeToDark')}>
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={t(theme === 'dark' ? 'topbar.themeToLight' : 'topbar.themeToDark')}>
            {theme === 'dark' ? <Sun className="size-5" aria-hidden /> : <Moon className="size-5" aria-hidden />}
          </Button>
        </Tooltip>

        <DropdownMenu>
          <DropdownTrigger asChild>
            <button type="button" className="transition-ui rounded-full p-0.5 hover:bg-surface-2" aria-label={t('a11y.userMenu')}>
              <Avatar name={me?.name ?? ''} size="sm" />
            </button>
          </DropdownTrigger>
          <DropdownContent>
            {me && (
              <DropdownLabel>
                <span className="block font-semibold text-foreground">{me.name}</span>
                <span className="block">{t(`topbar.plan.${me.plan}`)}</span>
              </DropdownLabel>
            )}
            <DropdownSeparator />
            <DropdownItem onSelect={() => navigate('/app/settings')}>
              <User className="size-4" aria-hidden />
              {t('topbar.profile')}
            </DropdownItem>
            <DropdownItem onSelect={() => navigate('/app/settings?tab=billing')}>
              <Settings className="size-4" aria-hidden />
              {t('topbar.billing')}
            </DropdownItem>
            <DropdownItem onSelect={() => navigate('/app/support')}>
              <Headset className="size-4" aria-hidden />
              {t('nav.support')}
            </DropdownItem>
            <DropdownItem onSelect={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
              <Languages className="size-4" aria-hidden />
              <span lang={lang === 'ar' ? 'en' : 'ar'}>{t('topbar.switchLanguage')}</span>
            </DropdownItem>
            <DropdownSeparator />
            <DropdownItem
              destructive
              onSelect={() => {
                signOut();
                navigate('/login');
              }}
            >
              <LogOut className="rtl-flip size-4" aria-hidden />
              {t('topbar.signOut')}
            </DropdownItem>
          </DropdownContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
