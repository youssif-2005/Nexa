import { NavLink } from 'react-router-dom';
import { CalendarClock, Home, Menu, PenSquare, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useUiStore } from '@/stores/ui';
import { Drawer } from '@/components/ui/Dialog';
import { SidebarNav } from './Sidebar';

/** Drawer with the full navigation (below 1024px). Opens from the start side. */
export function MobileNavDrawer() {
  const { t } = useTranslation();
  const { mobileNavOpen, setMobileNavOpen } = useUiStore();
  return (
    <Drawer open={mobileNavOpen} onOpenChange={setMobileNavOpen} title={t('common.appName')} side="start" className="max-w-[300px]">
      <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
    </Drawer>
  );
}

/** Bottom navigation with at most 5 items (below 768px). */
export function BottomNav() {
  const { t } = useTranslation();
  const { setMobileNavOpen, setAssistantOpen } = useUiStore();
  const item = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs';
  const linkCls = ({ isActive }: { isActive: boolean }) => cn(item, isActive ? 'font-semibold text-primary' : 'text-muted-foreground');
  return (
    <nav aria-label={t('a11y.mobileNav')} className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      <NavLink to="/app" end className={linkCls}>
        <Home className="size-5" aria-hidden />
        {t('nav.home')}
      </NavLink>
      <NavLink to="/app/content" className={linkCls}>
        <PenSquare className="size-5" aria-hidden />
        {t('nav.create')}
      </NavLink>
      <NavLink to="/app/scheduler" className={linkCls}>
        <CalendarClock className="size-5" aria-hidden />
        {t('nav.schedulerShort')}
      </NavLink>
      <button type="button" className={cn(item, 'text-muted-foreground')} onClick={() => setAssistantOpen(true)}>
        <Sparkles className="size-5" aria-hidden />
        {t('nav.assistant')}
      </button>
      <button type="button" className={cn(item, 'text-muted-foreground')} onClick={() => setMobileNavOpen(true)}>
        <Menu className="size-5" aria-hidden />
        {t('nav.more')}
      </button>
    </nav>
  );
}
