import { useState } from 'react';
import { Activity, Building2, KeyRound, LayoutDashboard, LogOut, Menu, MessageCircle, ScrollText, ShieldCheck, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { adminApi, useAdminMe, useSupportWaiting } from '@/api/admin';
import { ApiError } from '@/api/http';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dialog, Drawer } from '@/components/ui/Dialog';
import { DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { ErrorState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { LoadingRegion, SkeletonCard } from '@/components/ui/Skeleton';
import { Logo } from '@/components/layout/Logo';
import { newPassword } from '@/features/auth/schemas';
import { SettingsButtons } from '@/features/marketing/MarketingLayout';
import { toast } from '@/stores/toast';
import { useFormat } from './parts';

const NAV = [
  { key: 'overview', to: '/admin', icon: LayoutDashboard },
  { key: 'customers', to: '/admin/customers', icon: Building2 },
  { key: 'messages', to: '/admin/messages', icon: MessageCircle },
  { key: 'ai', to: '/admin/ai', icon: Activity },
  { key: 'problems', to: '/admin/problems', icon: TriangleAlert },
  { key: 'site', to: '/admin/site', icon: SlidersHorizontal },
  { key: 'admins', to: '/admin/admins', icon: ShieldCheck },
  { key: 'log', to: '/admin/log', icon: ScrollText },
];

function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const waiting = useSupportWaiting().data?.count ?? 0;
  return (
    <nav aria-label={t('admin.navLabel')}>
      <ul className="flex flex-col gap-0.5">
        {NAV.map(({ key, to, icon: Icon }) => (
          <li key={key}>
            <NavLink
              to={to}
              end={to === '/admin'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'transition-ui flex min-h-11 items-center gap-3 rounded-md px-3 text-base',
                  isActive ? 'bg-primary-soft font-semibold text-on-primary-soft' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground',
                )
              }
            >
              <Icon className="size-5 shrink-0" aria-hidden />
              {t(`admin.nav.${key}`)}
              {key === 'messages' && waiting > 0 && (
                <span className="tabular ms-auto grid min-w-6 place-items-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold text-on-primary">
                  {f.num(waiting)}
                  <span className="sr-only"> {t('admin.messages.status.waiting')}</span>
                </span>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<{ current?: string; next?: string }>({});
  const [saving, setSaving] = useState(false);

  const close = (o: boolean) => {
    if (!o) {
      setCurrent('');
      setNext('');
      setErrors({});
    }
    onOpenChange(o);
  };

  const save = async () => {
    const check = newPassword.safeParse(next);
    if (!current || !check.success) {
      setErrors({
        current: current ? undefined : t('auth.errors.passwordRequired'),
        next: check.success ? undefined : t(`auth.errors.${check.error.issues[0].message}`),
      });
      return;
    }
    setSaving(true);
    try {
      await adminApi.changePassword(current, next);
      toast({ tone: 'success', title: t('admin.account.saved') });
      close(false);
    } catch (e) {
      setErrors({ current: t(e instanceof ApiError && e.code === 'wrong_password' ? 'admin.account.wrong' : 'auth.errors.network') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close} title={t('admin.account.changePassword')}>
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t('admin.account.current')} error={errors.current} required>
          {(a) => <PasswordInput {...a} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />}
        </Field>
        <Field label={t('auth.fields.newPassword')} help={t('auth.fields.passwordHelp')} error={errors.next} required>
          {(a) => <PasswordInput {...a} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />}
        </Field>
        <Button type="submit" loading={saving} className="self-end">
          {t('common.save')}
        </Button>
      </form>
    </Dialog>
  );
}

/** The admin panel shell. The guard here is only for the page flow: the backend checks every request itself. */
export function AdminLayout() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { data: me, isPending, isError, refetch } = useAdminMe();
  const [navOpen, setNavOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  if (isPending) {
    return (
      <LoadingRegion className="mx-auto grid w-full max-w-[var(--content-max)] gap-4 p-8 sm:grid-cols-2">
        <SkeletonCard />
        <SkeletonCard />
      </LoadingRegion>
    );
  }
  if (isError) return <ErrorState onRetry={() => void refetch()} />;
  if (!me) return <Navigate to="/admin/login" replace state={{ from: pathname }} />;

  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="sticky top-0 z-[var(--z-sidebar)] hidden h-dvh w-[var(--sidebar-width)] shrink-0 flex-col border-e border-border bg-surface lg:flex">
        <div className="flex h-[var(--topbar-height)] items-center border-b border-border px-4">
          <Logo to="/admin" />
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <AdminNav />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[var(--z-sticky)] flex h-[var(--topbar-height)] items-center gap-2 border-b border-border bg-surface px-3 sm:px-5">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('admin.openMenu')} onClick={() => setNavOpen(true)}>
            <Menu className="size-5" aria-hidden />
          </Button>
          <Badge tone="primary" icon={<ShieldCheck className="size-3.5" aria-hidden />}>
            {t('admin.badge')}
          </Badge>
          <div className="ms-auto flex items-center gap-1">
            <SettingsButtons />
            <DropdownMenu>
              <DropdownTrigger asChild>
                <button type="button" className="transition-ui grid size-11 place-items-center rounded-full hover:bg-surface-2" aria-label={t('admin.account.menu')}>
                  <Avatar name={me.name} size="sm" />
                </button>
              </DropdownTrigger>
              <DropdownContent>
                <DropdownLabel>
                  <span className="block font-semibold text-foreground">{me.name}</span>
                  <bdi className="block">{me.email}</bdi>
                </DropdownLabel>
                <DropdownSeparator />
                <DropdownItem onSelect={() => setPasswordOpen(true)}>
                  <KeyRound className="size-4" aria-hidden />
                  {t('admin.account.changePassword')}
                </DropdownItem>
                <DropdownItem
                  destructive
                  onSelect={() => void adminApi.signOut().catch(() => toast({ tone: 'error', title: t('auth.errors.network') }))}
                >
                  <LogOut className="rtl-flip size-4" aria-hidden />
                  {t('admin.account.signOut')}
                </DropdownItem>
              </DropdownContent>
            </DropdownMenu>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[var(--content-max)] flex-1 px-4 pb-10 pt-6 outline-none sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
      <Drawer open={navOpen} onOpenChange={setNavOpen} title={t('admin.badge')} side="start" className="max-w-[300px]">
        <AdminNav onNavigate={() => setNavOpen(false)} />
      </Drawer>
      <PasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </div>
  );
}
