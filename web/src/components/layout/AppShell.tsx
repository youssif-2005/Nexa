import { useState } from 'react';
import { Menu, Plus } from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useMe } from '@/api/hooks';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Dialog';
import { accountArea, areas } from './areas';
import { Logo } from './Logo';
import { AccountMenu, AssistantButton, BrandName, CountBadge, NotificationsButton, Overlays, PageTabs, areaHome, useHere, useWaiting } from './shellParts';

/* The frame of the app: one side menu with six places, the pages of each place as tabs, and "new post" always in reach. */

function AreaMenu({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { area } = useHere();
  const waiting = useWaiting();
  return (
    <nav aria-label={t('a11y.mainNav')} className="flex flex-col gap-1">
      {areas.map((a) => {
        const on = a.key === area?.key;
        return (
          <Link key={a.key} to={areaHome(a)} onClick={onNavigate} aria-current={on ? 'page' : undefined} className={cn('transition-ui flex min-h-12 items-center gap-3 rounded-md px-4 text-base', on ? 'bg-primary-soft font-semibold text-on-primary-soft' : 'text-foreground hover:bg-surface-2')}>
            <a.icon className="size-5 shrink-0" aria-hidden />
            <span className="flex-1">{t(`main.areas.${a.key}`)}</span>
            {a.key === 'publish' && <CountBadge n={waiting} />}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const { area, page } = useHere();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-dvh bg-aurora">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-e border-border bg-surface p-4 lg:flex">
        <div className="px-2 pt-2">
          <Logo />
        </div>
        <Button asChild size="lg" block>
          <Link to="/app/create">
            <Plus className="size-5" aria-hidden />
            {t('main.newPost')}
          </Link>
        </Button>
        <div className="flex-1 overflow-y-auto">
          <AreaMenu />
        </div>
        <AccountMenu className="w-full p-2">
          <Avatar name={me?.name ?? ''} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-foreground">
              <BrandName />
            </span>
            <span className="block truncate text-sm text-muted-foreground">{t('main.accountHint')}</span>
          </span>
        </AccountMenu>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[var(--z-sticky)] flex h-16 items-center gap-1 border-b border-border bg-surface px-3 lg:static lg:border-b-0 lg:bg-transparent lg:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('a11y.openMenu')} onClick={() => setOpen(true)}>
            <Menu className="size-5" aria-hidden />
          </Button>
          <span className="font-heading text-lg font-semibold text-foreground lg:hidden">{area ? t(`main.areas.${area.key}`) : ''}</span>
          <div className="ms-auto flex items-center gap-1">
            <AssistantButton label className="max-sm:hidden" />
            <AssistantButton className="sm:hidden" />
            <NotificationsButton />
          </div>
        </header>
        <main id="main" tabIndex={-1} className={cn('mx-auto w-full flex-1 px-4 pt-4 outline-none sm:px-6 lg:px-8 lg:pb-12 lg:pt-0 max-lg:pb-28 max-lg:has-[[data-step-bar]]:pb-0', page?.key === 'create' && 'max-lg:flex max-lg:flex-col', area?.key === 'home' ? 'max-w-[var(--content-wide)]' : 'max-w-[var(--content-max)]')}>
          <PageTabs
            className="mb-6 flex gap-6 overflow-x-auto border-b border-border"
            item={(_, on) => cn('transition-ui -mb-px flex min-h-12 items-center gap-2 whitespace-nowrap border-b-2 px-1', on ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}
          />
          <Outlet />
        </main>
      </div>

      <nav aria-label={t('a11y.mobileNav')} className={cn('fixed inset-x-0 bottom-0 z-[var(--z-sticky)] grid grid-cols-5 items-end border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden', page?.key === 'create' && 'hidden')}>
        {[areas[0], areas[2], undefined, areas[3], areas[4]].map((a) =>
          a ? (
            <NavLink key={a.key} to={areaHome(a)} end={a.key === 'home'} className={({ isActive }) => cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs', isActive ? 'font-semibold text-primary' : 'text-muted-foreground')}>
              <a.icon className="size-5" aria-hidden />
              {t(`main.areas.${a.key}`)}
            </NavLink>
          ) : (
            <Link key="new" to="/app/create" className="flex flex-col items-center gap-0.5 pb-1.5 text-xs font-semibold text-primary">
              <span className="-mt-5 grid size-13 place-items-center rounded-full bg-cta text-on-cta shadow-glow-cyan">
                <Plus className="size-6" aria-hidden />
              </span>
              {t('main.newPostShort')}
            </Link>
          ),
        )}
      </nav>
      <Drawer open={open} onOpenChange={setOpen} title={t('common.appName')} side="start" className="max-w-[300px]">
        <AreaMenu onNavigate={() => setOpen(false)} />
        <div className="mt-6 border-t border-border pt-4">
          {accountArea.pages.map((p) => (
            <Link key={p.key} to={p.to} onClick={() => setOpen(false)} className="flex min-h-12 items-center gap-3 rounded-md px-4 text-muted-foreground hover:bg-surface-2">
              <p.icon className="size-5" aria-hidden />
              {t(`main.pages.${p.key}`)}
            </Link>
          ))}
        </div>
        <div className="mt-4">
          <AccountMenu />
        </div>
      </Drawer>
      <Overlays />
    </div>
  );
}
