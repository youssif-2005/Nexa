import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpCircle, Bell, Check, CreditCard, Info, Palette, Receipt, ShieldCheck, Trash2, User as UserIcon, UserPlus, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { api, ApiError } from '@/api/client';
import { errorText } from '@/app/apiErrors';
import { queryKeys, useCreditUsage, useCredits, useInvoices, useMe, useNotificationPrefs, usePlans, useTeam, useTeamLimit } from '@/api/hooks';
import type { NotificationPrefs, Plan, PlanId, TeamMember, TeamRole } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Checkbox';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Meter } from '@/components/ui/Meter';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { useUiStore } from '@/stores/ui';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import type { Billing } from '@/features/marketing/parts';

const tabs = ['profile', 'preferences', 'team', 'billing'] as const;
type Tab = (typeof tabs)[number];
const tabIcon: Record<Tab, typeof UserIcon> = { profile: UserIcon, preferences: Palette, team: Users, billing: CreditCard };
const planOrder: PlanId[] = ['free', 'pro', 'business'];

export function SettingsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = (tabs as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'profile';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('settingsPage.title')} description={t('settingsPage.description')} />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'profile' ? {} : { tab: v }, { replace: true })}>
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList>
            {tabs.map((k) => {
              const Icon = tabIcon[k];
              return (
                <TabsTrigger key={k} value={k} className="max-sm:data-[state=inactive]:[&>span]:sr-only">
                  <Icon className="size-4" aria-hidden />
                  <span>{t(`settingsPage.tabs.${k}`)}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
        <TabsContent value="profile" className="mt-6">
          <Profile />
        </TabsContent>
        <TabsContent value="preferences" className="mt-6">
          <Preferences />
        </TabsContent>
        <TabsContent value="team" className="mt-6">
          <Team />
        </TabsContent>
        <TabsContent value="billing" className="mt-6">
          <BillingTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------- Profile ----------

function Profile() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const me = useMe();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});

  useEffect(() => {
    if (me.data) {
      setName(me.data.name);
      setPhone(me.data.phone ?? '');
    }
  }, [me.data]);

  if (!me.data) return <SkeletonCard />;
  const dirty = name !== me.data.name || phone !== (me.data.phone ?? '');

  const save = async () => {
    const next = {
      name: name.trim() ? undefined : t('settingsPage.profile.nameRequired'),
      phone: !phone.trim() || /^01[0125]\d{8}$/.test(phone.trim()) ? undefined : t('settingsPage.profile.phoneInvalid'),
    };
    setErrors(next);
    if (next.name || next.phone) return;
    setSaving(true);
    try {
      const user = await api.account.updateProfile({ name: name.trim(), phone: phone.trim() || undefined });
      queryClient.setQueryData(queryKeys.me, user);
      void queryClient.invalidateQueries({ queryKey: ['team'] });
      toast({ tone: 'success', title: t('settingsPage.profile.saved') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <span className="grid size-16 shrink-0 place-items-center rounded-full bg-primary-soft text-2xl font-bold text-on-primary-soft" aria-hidden>
            {me.data.name.trim()[0]}
          </span>
          <div className="min-w-0">
            <bdi className="block truncate text-lg font-semibold text-foreground">{me.data.name}</bdi>
            <span className="ltr-run block truncate text-sm text-muted-foreground">{me.data.email}</span>
          </div>
        </div>
        <Field label={t('settingsPage.profile.name')} required error={errors.name}>
          {(a) => <Input {...a} dir="auto" autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t('settingsPage.profile.email')} help={t('settingsPage.profile.emailHelp')}>
          {(a) => <Input {...a} dir="ltr" type="email" value={me.data!.email} disabled className="text-start" />}
        </Field>
        <Field label={t('settingsPage.profile.phone')} optional help={t('settingsPage.profile.phoneHelp')} error={errors.phone}>
          {(a) => <Input {...a} dir="ltr" type="tel" inputMode="tel" autoComplete="tel" placeholder={t('settingsPage.profile.phonePlaceholder')} className="tabular text-start" value={phone} onChange={(e) => setPhone(e.target.value)} />}
        </Field>
        <Button className="self-start" disabled={!dirty} loading={saving} onClick={() => void save()}>
          {t('settingsPage.profile.save')}
        </Button>
      </Card>
      <PasswordCard />
    </div>
  );
}

function PasswordCard() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<{ current?: string; next?: string }>({});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const e = { current: current ? undefined : t('settingsPage.password.currentRequired'), next: next.length >= 8 ? undefined : t('settingsPage.password.tooShort') };
    setError(e);
    if (e.current || e.next) return;
    setSaving(true);
    try {
      await api.account.changePassword(current, next);
      setCurrent('');
      setNext('');
      toast({ tone: 'success', title: t('settingsPage.password.saved') });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'wrong_password') setError({ current: t('settingsPage.password.wrong') });
      else toast({ tone: 'error', title: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="flex flex-col gap-5 self-start">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
        <ShieldCheck className="size-5 text-primary" aria-hidden />
        {t('settingsPage.password.title')}
      </h2>
      <Field label={t('settingsPage.password.current')} error={error.current}>
        {(a) => <PasswordInput {...a} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
      </Field>
      <Field label={t('settingsPage.password.new')} help={t('settingsPage.password.help')} error={error.next}>
        {(a) => <PasswordInput {...a} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
      </Field>
      <Button variant="secondary" className="self-start" loading={saving} onClick={() => void save()}>
        {t('settingsPage.password.save')}
      </Button>
    </Card>
  );
}

// ---------- Preferences ----------

const alertKeys = ['approvals', 'occasions', 'failures', 'creditsLow', 'weekly'] as const;
const channelKeys = ['email', 'telegram'] as const;

function Preferences() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { lang, setLang, theme, setTheme } = useUiStore();
  const prefs = useNotificationPrefs();

  const toggle = async (key: keyof NotificationPrefs, value: boolean) => {
    if (!prefs.data) return;
    const next = { ...prefs.data, [key]: value };
    queryClient.setQueryData(['notification-prefs'], next);
    await api.account.saveNotificationPrefs(next);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="flex flex-col gap-6 self-start">
        <h2 className="text-lg font-semibold text-foreground">{t('settingsPage.prefs.display')}</h2>
        <ChoiceGroup
          legend={t('settingsPage.prefs.language')}
          value={lang}
          onChange={(v) => setLang(v as typeof lang)}
          options={[
            { value: 'ar', label: 'العربية' },
            { value: 'en', label: 'English' },
          ]}
        />
        <ChoiceGroup
          legend={t('settingsPage.prefs.theme')}
          value={theme}
          onChange={(v) => setTheme(v as typeof theme)}
          options={[
            { value: 'light', label: t('settingsPage.prefs.light') },
            { value: 'dark', label: t('settingsPage.prefs.dark') },
          ]}
        />
        <p className="text-sm text-muted-foreground">{t('settingsPage.prefs.displayNote')}</p>
      </Card>

      <Card className="flex flex-col gap-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <Bell className="size-5 text-primary" aria-hidden />
          {t('settingsPage.prefs.notifications')}
        </h2>
        {!prefs.data ? (
          <SkeletonCard />
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-border">
              {alertKeys.map((k) => (
                <li key={k} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="font-medium text-foreground">{t(`settingsPage.prefs.alerts.${k}`)}</p>
                    <p className="text-sm text-muted-foreground">{t(`settingsPage.prefs.alerts.${k}Body`)}</p>
                  </div>
                  <Switch label={t(`settingsPage.prefs.alerts.${k}`)} checked={prefs.data![k]} onCheckedChange={(v) => void toggle(k, v)} className="shrink-0 [&>label]:sr-only" />
                </li>
              ))}
            </ul>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-foreground">{t('settingsPage.prefs.channels')}</legend>
              <p className="mb-3 text-sm text-muted-foreground">{t('settingsPage.prefs.inApp')}</p>
              <div className="flex flex-col gap-3">
                {channelKeys.map((k) => (
                  <Switch key={k} label={t(`settingsPage.prefs.channel.${k}`)} checked={prefs.data![k]} onCheckedChange={(v) => void toggle(k, v)} />
                ))}
              </div>
            </fieldset>
          </>
        )}
      </Card>
    </div>
  );
}

// ---------- Team ----------

function Team() {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const team = useTeam();
  const limit = useTeamLimit();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<TeamRole, 'owner'>>('editor');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (!team.data || limit.data === undefined) return <SkeletonCard />;
  const full = team.data.length >= limit.data;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['team'] });

  const invite = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t('settingsPage.team.emailInvalid'));
    setError(undefined);
    setBusy(true);
    try {
      await api.team.invite(email, role);
      setEmail('');
      refresh();
      toast({ tone: 'success', title: t('settingsPage.team.invited') });
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'duplicate' ? t('settingsPage.team.duplicate') : e instanceof ApiError && e.code === 'limit' ? t('settingsPage.team.full') : t('auth.errors.network'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m: TeamMember) => {
    await api.team.remove(m.id);
    refresh();
    toast({
      tone: 'info',
      title: t('settingsPage.team.removed', { name: '\u2068' + m.name + '\u2069' }),
      actionLabel: t('common.undo'),
      onAction: () => void api.team.restore(m).then(refresh),
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">{t('settingsPage.team.title')}</h2>
          <Badge>{t('settingsPage.team.seats', { used: formatNumber(team.data.length, lang), total: formatNumber(limit.data, lang) })}</Badge>
        </div>
        <ul className="flex flex-col divide-y divide-border">
          {team.data.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 font-semibold text-foreground" aria-hidden>
                {m.name.trim()[0]?.toUpperCase()}
              </span>
              <div className="min-w-40 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                  <bdi>{m.name}</bdi>
                  {m.status === 'invited' && <Badge tone="warning">{t('settingsPage.team.pending')}</Badge>}
                </p>
                <p className="ltr-run truncate text-sm text-muted-foreground">{m.email}</p>
              </div>
              {m.role === 'owner' ? (
                <Badge tone="primary">{t('settingsPage.team.roles.owner')}</Badge>
              ) : (
                <div className="flex items-center gap-1">
                  <label className="sr-only" htmlFor={`role-${m.id}`}>
                    {t('settingsPage.team.roleFor', { name: m.name })}
                  </label>
                  <select
                    id={`role-${m.id}`}
                    value={m.role}
                    onChange={(e) => void api.team.setRole(m.id, e.target.value as Exclude<TeamRole, 'owner'>).then(refresh)}
                    className="h-9 rounded-md border border-border-strong bg-surface px-2 text-sm text-foreground"
                  >
                    <option value="editor">{t('settingsPage.team.roles.editor')}</option>
                    <option value="viewer">{t('settingsPage.team.roles.viewer')}</option>
                  </select>
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={t('settingsPage.team.remove', { name: m.name })}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    }
                    title={t('settingsPage.team.removeTitle', { name: m.name })}
                    description={t('settingsPage.team.removeBody')}
                    confirmLabel={t('settingsPage.team.removeConfirm')}
                    onConfirm={() => void remove(m)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
        <dl className="grid gap-2 rounded-md bg-surface-2 p-3 text-sm sm:grid-cols-2">
          {(['editor', 'viewer'] as const).map((r) => (
            <div key={r}>
              <dt className="font-medium text-foreground">{t(`settingsPage.team.roles.${r}`)}</dt>
              <dd className="text-muted-foreground">{t(`settingsPage.team.roles.${r}Body`)}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="flex flex-col gap-4 self-start">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <UserPlus className="size-5 text-primary" aria-hidden />
          {t('settingsPage.team.invite')}
        </h2>
        {full ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-foreground">{t('settingsPage.team.fullBody')}</p>
            <UpgradeButton />
          </div>
        ) : (
          <>
            <Field label={t('settingsPage.team.email')} error={error}>
              {(a) => <Input {...a} dir="ltr" type="email" autoComplete="off" className="text-start" value={email} onChange={(e) => setEmail(e.target.value)} />}
            </Field>
            <ChoiceGroup
              legend={t('settingsPage.team.role')}
              value={role}
              onChange={(v) => setRole(v as typeof role)}
              options={(['editor', 'viewer'] as const).map((r) => ({ value: r, label: t(`settingsPage.team.roles.${r}`) }))}
            />
            <Button loading={busy} onClick={() => void invite()}>
              {t('settingsPage.team.send')}
            </Button>
            <p className="text-xs text-muted-foreground">{t('settingsPage.team.demoNote')}</p>
          </>
        )}
      </Card>
    </div>
  );
}

function UpgradeButton() {
  const { t } = useTranslation();
  const [, setParams] = useSearchParams();
  return (
    <Button variant="secondary" size="sm" className="self-start" onClick={() => setParams({ tab: 'billing' }, { replace: true })}>
      <ArrowUpCircle className="size-4" aria-hidden />
      {t('settingsPage.billing.upgradeCta')}
    </Button>
  );
}

// ---------- Plan and billing ----------

function BillingTab() {
  const { t } = useTranslation();
  const lang = useLang();
  const me = useMe();
  const credits = useCredits();
  const usage = useCreditUsage();
  const plans = usePlans();
  const [billing, setBilling] = useState<Billing>('monthly');
  const [target, setTarget] = useState<Plan | null>(null);

  if (!me.data || !credits.data || !plans.data) return <SkeletonCard />;
  const plan = me.data.plan;
  const c = credits.data;
  const left = Math.max(0, c.total - c.used);
  const days = Math.max(0, Math.ceil((new Date(c.renewsAt).getTime() - Date.now()) / 86400000));
  const maxUsage = Math.max(1, ...(usage.data ?? []).map((u) => u.credits));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">{t('settingsPage.billing.current')}</p>
          <div className="flex items-center gap-2">
            <h2 className="font-heading text-2xl font-bold text-foreground">{t(`marketing.pricing.plans.${plan}.name`)}</h2>
            <Badge tone="success">{t('settingsPage.billing.active')}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{t('settingsPage.billing.renews', { date: formatDate(c.renewsAt, lang) })}</p>
          <Meter value={c.used} max={c.total} label={t('settingsPage.billing.creditsUsed')} valueText={t('settingsPage.billing.usedOf', { used: formatNumber(c.used, lang), total: formatNumber(c.total, lang) })} />
          <p className="text-foreground">
            <span className="tabular text-3xl font-bold">{formatNumber(left, lang)}</span> <span className="text-muted-foreground">{t('settingsPage.billing.left', { count: left, days: formatNumber(days, lang) })}</span>
          </p>
          {left / c.total < 0.2 && (
            <p role="status" className="rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">
              {t('settingsPage.billing.lowCredits')}
            </p>
          )}
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t('settingsPage.billing.creditsHelp')}
          </p>
        </Card>

        <Card className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold text-foreground">{t('settingsPage.billing.usageTitle')}</h2>
            <p className="text-sm text-muted-foreground">{t('settingsPage.billing.usageBody')}</p>
          </div>
          {!usage.data ? (
            <SkeletonCard />
          ) : usage.data.every((u) => u.credits === 0) ? (
            <p className="rounded-md bg-surface-2 p-4 text-sm text-muted-foreground">{t('settingsPage.billing.usageEmpty')}</p>
          ) : (
            <table className="w-full text-sm">
              <caption className="sr-only">{t('settingsPage.billing.usageTitle')}</caption>
              <thead className="sr-only">
                <tr>
                  <th scope="col">{t('settingsPage.billing.tool')}</th>
                  <th scope="col">{t('settingsPage.billing.credits')}</th>
                </tr>
              </thead>
              <tbody>
                {usage.data.map((u) => (
                  <tr key={u.tool}>
                    <th scope="row" className="w-36 py-2 pe-3 text-start font-medium text-foreground">
                      {t(`settingsPage.billing.tools.${u.tool}`)}
                    </th>
                    <td className="py-2">
                      <div className="flex items-center gap-3">
                        <div className="h-3 flex-1 overflow-hidden rounded-e-sm bg-surface-2" aria-hidden>
                          <div className="h-full rounded-e-sm bg-primary" style={{ inlineSize: `${(u.credits / maxUsage) * 100}%` }} />
                        </div>
                        <span className="tabular w-12 text-end text-foreground">{formatNumber(u.credits, lang)}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <section aria-labelledby="plans-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="plans-title" className="text-lg font-semibold text-foreground">
              {t('settingsPage.billing.plansTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('settingsPage.billing.plansBody')}</p>
          </div>
          <div role="group" aria-label={t('marketing.pricing.billingLabel')} className="inline-flex rounded-full border border-border bg-surface p-1">
            {(['monthly', 'yearly'] as const).map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={billing === b}
                onClick={() => setBilling(b)}
                className={cn('transition-ui h-9 rounded-full px-4 text-sm font-semibold', billing === b ? 'bg-primary text-on-primary' : 'text-muted-foreground hover:text-foreground')}
              >
                {t(`marketing.pricing.${b}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {planOrder.map((id) => {
            const p = plans.data!.find((x) => x.id === id)!;
            const isCurrent = id === plan;
            const up = planOrder.indexOf(id) > planOrder.indexOf(plan);
            const price = billing === 'yearly' ? p.yearlyMonthlyPrice : p.monthlyPrice;
            return (
              <Card key={id} className={cn('flex flex-col gap-3', isCurrent && 'border-2 border-primary')}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-heading text-xl font-bold text-foreground">{t(`marketing.pricing.plans.${id}.name`)}</h3>
                  {isCurrent ? <Badge tone="primary">{t('settingsPage.billing.yourPlan')}</Badge> : p.recommended && <Badge tone="accent">{t('marketing.pricing.recommended')}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">{t(`marketing.pricing.plans.${id}.fit`)}</p>
                <p className="flex items-baseline gap-1.5">
                  <span className="tabular font-heading text-3xl font-bold text-foreground">{price === 0 ? t('marketing.pricing.free') : formatCurrency(price, lang)}</span>
                  {price > 0 && <span className="text-sm text-muted-foreground">{t('marketing.pricing.perMonth')}</span>}
                </p>
                <p className="tabular rounded-md bg-accent-soft px-3 py-1.5 text-sm font-medium text-accent-text">{t('marketing.pricing.creditsPerMonth', { n: formatNumber(p.credits, lang) })}</p>
                <ul className="flex flex-1 flex-col gap-2 text-sm">
                  {p.highlights.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-foreground">
                      <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                      {t(`marketing.pricing.features.${f}`)}
                    </li>
                  ))}
                </ul>
                <Button variant={up ? 'primary' : 'secondary'} disabled={isCurrent} onClick={() => setTarget(p)}>
                  {isCurrent ? t('settingsPage.billing.currentPlan') : up ? t('settingsPage.billing.upgradeTo', { plan: t(`marketing.pricing.plans.${id}.name`) }) : t('settingsPage.billing.downgradeTo', { plan: t(`marketing.pricing.plans.${id}.name`) })}
                </Button>
              </Card>
            );
          })}
        </div>
      </section>

      <Invoices />

      <Checkout plan={target} billing={billing} current={plan} onClose={() => setTarget(null)} />
    </div>
  );
}

function Invoices() {
  const { t } = useTranslation();
  const lang = useLang();
  const invoices = useInvoices();
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
        <Receipt className="size-5 text-primary" aria-hidden />
        {t('settingsPage.billing.invoices')}
      </h2>
      {!invoices.data ? (
        <SkeletonCard />
      ) : !invoices.data.length ? (
        <p className="text-sm text-muted-foreground">{t('settingsPage.billing.noInvoices')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="py-2 text-start font-medium">{t('settingsPage.billing.date')}</th>
                <th scope="col" className="py-2 text-start font-medium">{t('settingsPage.billing.plan')}</th>
                <th scope="col" className="py-2 text-start font-medium">{t('settingsPage.billing.amount')}</th>
                <th scope="col" className="py-2 text-start font-medium">{t('settingsPage.billing.status')}</th>
              </tr>
            </thead>
            <tbody>
              {invoices.data.map((inv) => (
                <tr key={inv.id} className="border-b border-border last:border-b-0">
                  <td className="py-2.5 text-foreground">{formatDate(inv.date, lang)}</td>
                  <td className="py-2.5 text-foreground">{t(`marketing.pricing.plans.${inv.plan}.name`)}</td>
                  <td className="tabular py-2.5 text-foreground">{formatCurrency(inv.amount, lang)}</td>
                  <td className="py-2.5">
                    <Badge tone="success">{t('settingsPage.billing.paid')}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t('settingsPage.billing.demoNote')}</p>
    </Card>
  );
}

/** Demo checkout: a summary and a confirm button. No card details are collected or processed. */
function Checkout({ plan, billing, current, onClose }: { plan: Plan | null; billing: Billing; current: PlanId; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (!plan) return null;
  const name = t(`marketing.pricing.plans.${plan.id}.name`);
  const up = planOrder.indexOf(plan.id) > planOrder.indexOf(current);
  const amount = billing === 'yearly' ? plan.yearlyMonthlyPrice * 12 : plan.monthlyPrice;

  const confirm = async () => {
    setBusy(true);
    try {
      const user = await api.billing.changePlan(plan.id, billing);
      queryClient.setQueryData(queryKeys.me, user);
      for (const key of [queryKeys.credits, ['credit-usage'], ['invoices'], ['team-limit']]) void queryClient.invalidateQueries({ queryKey: key });
      toast({ tone: 'success', title: t('settingsPage.checkout.done', { plan: name }) });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={up ? t('settingsPage.checkout.titleUp', { plan: name }) : t('settingsPage.checkout.titleDown', { plan: name })}
      description={t('settingsPage.checkout.demo')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant={up ? 'primary' : 'destructive'} loading={busy} onClick={() => void confirm()}>
            {up ? t('settingsPage.checkout.confirmUp') : t('settingsPage.checkout.confirmDown')}
          </Button>
        </>
      }
    >
      <dl className="flex flex-col gap-3 rounded-md bg-surface-2 p-4 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t('settingsPage.checkout.plan')}</dt>
          <dd className="font-medium text-foreground">{name}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t('settingsPage.checkout.cycle')}</dt>
          <dd className="font-medium text-foreground">{t(`marketing.pricing.${billing}`)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t('settingsPage.checkout.credits')}</dt>
          <dd className="tabular font-medium text-foreground">{formatNumber(plan.credits, lang)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-border pt-3">
          <dt className="font-semibold text-foreground">{t('settingsPage.checkout.total')}</dt>
          <dd className="tabular font-bold text-foreground">{amount === 0 ? t('marketing.pricing.free') : formatCurrency(amount, lang)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-foreground">{up ? t('settingsPage.checkout.upNote') : t('settingsPage.checkout.downNote')}</p>
    </Dialog>
  );
}
