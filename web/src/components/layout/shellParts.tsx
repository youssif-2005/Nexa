import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Bell, Coins, Languages, LogOut, Moon, Rocket, Sparkles, Sun } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { useBrandKit, useCredits, useMe, useNotifications, usePosts } from '@/api/hooks';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { AssistantPanel } from '@/components/layout/Assistant';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { NotificationsPanel } from '@/components/layout/NotificationsPanel';
import { useSessionStore } from '@/stores/session';
import { useUiStore } from '@/stores/ui';
import { accountArea, locate, type Area, type Page } from './areas';
import { useLang } from '@/features/compose/parts';

export function useHere() {
  const { pathname, search } = useLocation();
  return useMemo(() => locate(pathname, search), [pathname, search]);
}

/** The address an area opens: its first daily page (content opens the ready pages, not the empty composer). */
export const areaHome = (area: Area) => (area.key === 'content' ? '/app/create' : area.pages[0].to);

/** How many posts wait for the owner: the one number worth showing in the navigation. */
export function useWaiting() {
  const posts = usePosts();
  return posts.data?.filter((p) => p.status === 'pending').length ?? 0;
}

export function CountBadge({ n, className }: { n: number; className?: string }) {
  const lang = useLang();
  if (!n) return null;
  return <span className={cn('tabular grid min-w-5 place-items-center rounded-full bg-warning-soft px-1.5 text-xs font-bold leading-5 text-on-warning-soft', className)}>{formatNumber(n, lang)}</span>;
}

export function NotificationsButton({ className, children }: { className?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { data } = useNotifications();
  const unread = data?.filter((n) => !n.read).length ?? 0;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn('transition-ui relative grid size-11 place-items-center rounded-md text-foreground hover:bg-surface-2', className)}
          aria-label={unread ? `${t('a11y.notifications')}, ${t('a11y.unreadCount', { count: unread })}` : t('a11y.notifications')}
        >
          <Bell className="size-5" aria-hidden />
          {children}
          {unread > 0 && (
            <span className="tabular absolute end-1 top-1 grid min-w-4.5 place-items-center rounded-full bg-danger px-1 text-xs font-bold leading-4.5 text-on-danger" aria-hidden>
              {formatNumber(unread, lang)}
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="z-[var(--z-popover)] w-[min(24rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-surface shadow-lg">
          <NotificationsPanel />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function AssistantButton({ className, label }: { className?: string; label?: boolean }) {
  const { t } = useTranslation();
  const setOpen = useUiStore((s) => s.setAssistantOpen);
  return (
    <Button variant="ghost" size={label ? 'md' : 'icon'} className={className} aria-label={t('main.askMinta')} onClick={() => setOpen(true)}>
      <Sparkles className="size-5" aria-hidden />
      {label && t('main.askMinta')}
    </Button>
  );
}

/** Everything that is set up once: brand, channels, plan, help, language and theme. */
export function AccountMenu({ children, className }: { children?: ReactNode; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { theme, toggleTheme, setLang } = useUiStore();
  const signOut = useSessionStore((s) => s.signOut);
  const { data: me } = useMe();
  const { data: credits } = useCredits();
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <button type="button" className={cn('transition-ui flex min-h-11 items-center gap-3 rounded-md p-1 text-start hover:bg-surface-2', className)} aria-label={t('a11y.userMenu')}>
          {children ?? <Avatar name={me?.name ?? ''} size="sm" />}
        </button>
      </DropdownTrigger>
      <DropdownContent>
        {me && (
          <DropdownLabel>
            <span className="block font-semibold text-foreground">{me.name}</span>
            <span className="block">{t(`topbar.plan.${me.plan}`)}</span>
          </DropdownLabel>
        )}
        {credits && (
          <DropdownItem onSelect={() => navigate('/app/settings?tab=billing')}>
            <Coins className="size-4" aria-hidden />
            {t('main.creditsLeft', { n: formatNumber(credits.total - credits.used, lang) })}
          </DropdownItem>
        )}
        <DropdownSeparator />
        {accountArea.pages.map((p) => (
          <DropdownItem key={p.key} onSelect={() => navigate(p.to)}>
            <p.icon className="size-4" aria-hidden />
            {t(`main.pages.${p.key}`)}
          </DropdownItem>
        ))}
        <DropdownItem onSelect={() => navigate('/app/soon')}>
          <Rocket className="size-4" aria-hidden />
          {t('main.pages.soon')}
        </DropdownItem>
        <DropdownSeparator />
        <DropdownItem onSelect={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
          <Languages className="size-4" aria-hidden />
          <span lang={lang === 'ar' ? 'en' : 'ar'}>{t('topbar.switchLanguage')}</span>
        </DropdownItem>
        <DropdownItem onSelect={toggleTheme}>
          {theme === 'dark' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
          {t(theme === 'dark' ? 'topbar.themeToLight' : 'topbar.themeToDark')}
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
  );
}

/** The pages of one place (for example Schedule / Occasions / Autopilot). Each version styles them its own way. */
export function PageTabs({ className, item }: { className?: string; item: (page: Page, active: boolean) => string }) {
  const { t } = useTranslation();
  const { area, page } = useHere();
  const ref = useRef<HTMLElement>(null);
  const active = page?.key;

  // On a phone the row is wider than the screen: bring the open page's tab into view.
  useEffect(() => {
    const row = ref.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && tab && row.scrollWidth > row.clientWidth) tab.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [active]);

  if (!area || area.pages.length < 2) return null;
  return (
    <nav ref={ref} aria-label={t(`main.areas.${area.key}`)} className={className}>
      {area.pages.map((p) => (
        <Link key={p.key} to={p.to} aria-current={p.key === page?.key ? 'page' : undefined} className={item(p, p.key === page?.key)}>
          <p.icon className="size-4 shrink-0" aria-hidden />
          {t(`main.pages.${p.key}`)}
        </Link>
      ))}
    </nav>
  );
}

export function BrandName() {
  const brand = useBrandKit();
  return <bdi>{brand.data?.brand_name ?? ''}</bdi>;
}

/** What every shell needs once: the assistant panel and Ctrl+K. */
export function Overlays() {
  return (
    <>
      <AssistantPanel />
      <CommandPalette />
    </>
  );
}
