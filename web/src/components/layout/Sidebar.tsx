import { NavLink } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useUiStore } from '@/stores/ui';
import { Tooltip } from '@/components/ui/Tooltip';
import { navGroups } from './nav';
import { Logo } from './Logo';

export function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { t, i18n } = useTranslation();
  // Tooltips open toward the content: left of an RTL sidebar, right of an LTR one.
  const tipSide = i18n.language === 'ar' ? 'left' : 'right';
  return (
    <nav aria-label={t('a11y.mainNav')} className="flex flex-col gap-5">
      {navGroups.map((group) => (
        <div key={group.key}>
          <p className={cn('mb-1.5 px-3 text-xs font-semibold text-muted-foreground', collapsed && 'sr-only')}>{t(`nav.groups.${group.key}`)}</p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const label = t(`nav.${item.key}`);
              const link = (
                <NavLink
                  to={item.to}
                  end={item.to === '/app'}
                  onClick={onNavigate}
                  aria-label={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'transition-ui flex min-h-11 items-center gap-3 rounded-md px-3 text-base',
                      collapsed && 'justify-center px-0',
                      isActive ? 'bg-primary-soft font-semibold text-on-primary-soft' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground',
                    )
                  }
                >
                  <item.icon className="size-5 shrink-0" aria-hidden />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              );
              return <li key={item.key}>{collapsed ? <Tooltip content={label} side={tipSide}>{link}</Tooltip> : link}</li>;
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Desktop sidebar on the inline-start side (right in Arabic). */
export function Sidebar() {
  const { t } = useTranslation();
  const { sidebarCollapsed, toggleSidebar } = useUiStore();
  const Toggle = sidebarCollapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <aside
      className={cn(
        'sticky top-0 z-[var(--z-sidebar)] hidden h-dvh shrink-0 flex-col border-e border-border bg-surface transition-[width] duration-[var(--duration-normal)] lg:flex',
        sidebarCollapsed ? 'w-[var(--sidebar-width-collapsed)]' : 'w-[var(--sidebar-width)]',
      )}
    >
      <div className={cn('flex h-[var(--topbar-height)] items-center border-b border-border px-4', sidebarCollapsed ? 'justify-center' : 'justify-between')}>
        {!sidebarCollapsed && <Logo />}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={t(sidebarCollapsed ? 'a11y.expandSidebar' : 'a11y.collapseSidebar')}
          aria-expanded={!sidebarCollapsed}
          className="transition-ui grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        >
          <Toggle className="rtl-flip size-5" aria-hidden />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        <SidebarNav collapsed={sidebarCollapsed} />
      </div>
    </aside>
  );
}
