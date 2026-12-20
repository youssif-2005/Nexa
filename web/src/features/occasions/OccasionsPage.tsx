import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, CalendarCheck, ChevronDown, EyeOff, MoreHorizontal, PartyPopper, Power, RotateCcw, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys, useOccasions, useOccasionSettings } from '@/api/hooks';
import type { OccasionSettings, OccasionType, OccasionView } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { SkeletonList } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { Countdown, localDate, OccasionDate, occasionTypes, SensitiveBadge, TypeIcon, typeIcon } from './parts';

export function OccasionsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const occasions = useOccasions();
  const settings = useOccasionSettings();
  const [type, setType] = useState<OccasionType | 'all'>('all');
  const [onlyRelevant, setOnlyRelevant] = useState(true);
  const [showHidden, setShowHidden] = useState(false);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.occasions });

  const setPref = async (o: OccasionView, patch: Parameters<typeof api.occasions.setPref>[1], message?: string, undo?: Parameters<typeof api.occasions.setPref>[1]) => {
    await api.occasions.setPref(o.id, patch);
    refresh();
    if (message) toast({ tone: 'info', title: message, ...(undo ? { actionLabel: t('occasionsPage.undo'), onAction: () => void api.occasions.setPref(o.id, undo).then(refresh) } : {}) });
  };

  const setLead = async (v: string) => {
    const next = { leadDays: Number(v) as OccasionSettings['leadDays'] };
    queryClient.setQueryData([...queryKeys.occasions, 'settings'], next);
    await api.occasions.updateSettings(next);
    refresh();
    toast({ tone: 'success', title: t('occasionsPage.leadSaved', { n: formatNumber(next.leadDays, lang) }) });
  };

  const all = occasions.data ?? [];
  const visible = all.filter((o) => !o.hidden);
  const hidden = all.filter((o) => o.hidden);
  const ready = visible.filter((o) => o.status === 'ready');
  const filtered = visible.filter((o) => (type === 'all' || o.type === type) && (!onlyRelevant || o.relevant));

  const months = useMemo(
    () =>
      filtered.reduce<{ key: string; label: string; items: OccasionView[] }[]>((acc, o) => {
        const d = localDate(o.date);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        const last = acc[acc.length - 1];
        if (last?.key === key) last.items.push(o);
        else acc.push({ key, label: formatDate(d, lang, { month: 'long', year: 'numeric' }), items: [o] });
        return acc;
      }, []),
    [filtered, lang],
  );

  const lead = settings.data?.leadDays ?? 14;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground md:text-3xl">{t('occasionsPage.title')}</h1>
          <p className="mt-1 text-muted-foreground">{t('occasionsPage.description')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BellRing className="size-5 text-muted-foreground" aria-hidden />
          <span id="lead-label" className="text-sm text-foreground">
            {t('occasionsPage.leadDays')}
          </span>
          <Select
            aria-labelledby="lead-label"
            className="w-44"
            value={String(lead)}
            onValueChange={(v) => void setLead(v)}
            options={[7, 10, 14].map((n) => ({ value: String(n), label: t('occasionsPage.leadOption', { n: formatNumber(n, lang) }) }))}
          />
        </div>
      </header>

      {occasions.isLoading ? (
        <SkeletonList rows={4} />
      ) : (
        <>
          {ready.length > 0 && (
            <section aria-labelledby="ready-title">
              <Card className="border-accent/40 bg-accent-soft/40">
                <div className="mb-4 flex items-start gap-3">
                  <Sparkles className="mt-0.5 size-5 shrink-0 text-accent-text" aria-hidden />
                  <div>
                    <h2 id="ready-title" className="font-semibold text-foreground">
                      {t('occasionsPage.readyTitle')}
                    </h2>
                    <p className="text-sm text-muted-foreground">{t('occasionsPage.readyBody')}</p>
                  </div>
                </div>
                <ul className="grid gap-3 md:grid-cols-2">
                  {ready.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3">
                      <TypeIcon type={o.type} className="size-10" />
                      <div className="min-w-40 flex-1">
                        <p className="font-semibold text-foreground">{t(o.nameKey)}</p>
                        <Countdown days={o.daysLeft} />
                      </div>
                      <Button asChild size="sm" className="w-full sm:w-auto">
                        <Link to={`/app/occasions/${o.id}`}>{t('occasionsPage.review')}</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}

          <div className="flex flex-col gap-3">
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">{t('occasionsPage.filters')}</legend>
              {(['all', ...occasionTypes] as const).map((ty) => {
                const Icon = ty === 'all' ? PartyPopper : typeIcon[ty];
                const selected = type === ty;
                return (
                  <button
                    key={ty}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setType(ty)}
                    className={cn(
                      'transition-ui inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-medium pointer-coarse:h-11',
                      selected ? 'border-primary bg-primary-soft text-on-primary-soft' : 'border-border bg-surface text-foreground hover:bg-surface-2',
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                    {ty === 'all' ? t('occasionsPage.all') : t(`occasionsPage.types.${ty}`)}
                  </button>
                );
              })}
            </fieldset>
            <Checkbox label={t('occasionsPage.onlyRelevant')} checked={onlyRelevant} onCheckedChange={setOnlyRelevant} />
          </div>

          {months.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck className="size-6" />}
              title={t('occasionsPage.emptyTitle')}
              description={t('occasionsPage.emptyBody')}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setType('all');
                    setOnlyRelevant(false);
                  }}
                >
                  {t('occasionsPage.clearFilters')}
                </Button>
              }
            />
          ) : (
            <div className="flex flex-col gap-6">
              {months.map((m) => (
                <section key={m.key} aria-labelledby={`m-${m.key}`}>
                  <h2 id={`m-${m.key}`} className="mb-3 text-lg font-semibold text-foreground">
                    {m.label}
                  </h2>
                  <ul className="flex flex-col gap-3">
                    {m.items.map((o) => (
                      <OccasionCard key={o.id} o={o} lead={lead} setPref={setPref} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          {hidden.length > 0 && (
            <section>
              <Button variant="ghost" size="sm" aria-expanded={showHidden} onClick={() => setShowHidden((s) => !s)}>
                <EyeOff className="size-4" aria-hidden />
                {t('occasionsPage.hiddenSection', { n: formatNumber(hidden.length, lang) })}
                <ChevronDown className={cn('transition-ui size-4', showHidden && 'rotate-180')} aria-hidden />
              </Button>
              {showHidden && (
                <ul className="mt-2 flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
                  {hidden.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 p-3">
                      <span className="text-muted-foreground">{t(o.nameKey)}</span>
                      <Button variant="secondary" size="sm" onClick={() => void setPref(o, { hidden: false })}>
                        <RotateCcw className="size-4" aria-hidden />
                        {t('occasionsPage.restore')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

type SetPref = (o: OccasionView, patch: { off?: boolean; hidden?: boolean; ignored?: boolean }, message?: string, undo?: { off?: boolean; hidden?: boolean; ignored?: boolean }) => Promise<void>;

function OccasionCard({ o, lead, setPref }: { o: OccasionView; lead: number; setPref: SetPref }) {
  const { t } = useTranslation();
  const lang = useLang();
  const name = t(o.nameKey);
  const muted = o.status === 'off' || o.status === 'ignored';
  const statusText = t(`occasionsPage.status.${o.status}`, { n: formatNumber(o.status === 'scheduled' ? o.postCount : lead, lang), ...(o.status === 'scheduled' ? { count: o.postCount } : {}) });

  return (
    <li>
      <Card className={cn('flex flex-col gap-4 sm:flex-row sm:items-center', muted && 'bg-surface-2')}>
        <div className="flex min-w-0 flex-1 gap-3">
          <TypeIcon type={o.type} className={cn(muted && 'bg-surface text-muted-foreground')} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className={cn('text-lg font-semibold', muted ? 'text-muted-foreground' : 'text-foreground')}>{name}</h3>
              <Countdown days={o.daysLeft} />
            </div>
            <OccasionDate occasion={o} />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{t(`occasionsPage.types.${o.type}`)}</Badge>
              <Badge tone={o.relevant ? 'success' : 'neutral'}>{o.businessTypes === 'all' ? t('occasionsPage.relevantAll') : o.relevant ? t('occasionsPage.relevantFor') : t('occasionsPage.notRelevant')}</Badge>
              {o.sensitive && <SensitiveBadge />}
            </div>
            <p className={cn('mt-2 flex items-center gap-1.5 text-sm', o.status === 'ready' ? 'font-medium text-accent-text' : 'text-muted-foreground')}>
              {o.status === 'off' ? <Power className="size-4" aria-hidden /> : o.status === 'scheduled' ? <CalendarCheck className="size-4" aria-hidden /> : <BellRing className="size-4" aria-hidden />}
              {statusText}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:justify-end">
          {o.status === 'scheduled' ? (
            <Button asChild variant="secondary" size="sm">
              <Link to="/app/scheduler">{t('occasionsPage.viewScheduled')}</Link>
            </Button>
          ) : o.status === 'off' ? (
            <Button variant="secondary" size="sm" onClick={() => void setPref(o, { off: false })}>
              <Power className="size-4" aria-hidden />
              {t('occasionsPage.turnOn')}
            </Button>
          ) : o.status === 'ignored' ? (
            <Button variant="secondary" size="sm" onClick={() => void setPref(o, { ignored: false })}>
              <RotateCcw className="size-4" aria-hidden />
              {t('occasionsPage.unignore')}
            </Button>
          ) : (
            <Button asChild size="sm" variant={o.status === 'ready' ? 'primary' : 'secondary'}>
              <Link to={`/app/occasions/${o.id}`}>
                <Sparkles className="size-4" aria-hidden />
                {o.status === 'ready' ? t('occasionsPage.review') : t('occasionsPage.prepare')}
              </Link>
            </Button>
          )}
          <DropdownMenu>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('occasionsPage.actions', { name })}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              {o.enabled ? (
                <DropdownItem onSelect={() => void setPref(o, { off: true })}>
                  <Power className="size-4" aria-hidden />
                  {t('occasionsPage.turnOff')}
                </DropdownItem>
              ) : (
                <DropdownItem onSelect={() => void setPref(o, { off: false })}>
                  <Power className="size-4" aria-hidden />
                  {t('occasionsPage.turnOn')}
                </DropdownItem>
              )}
              <DropdownItem destructive onSelect={() => void setPref(o, { hidden: true }, t('occasionsPage.hidden', { name }), { hidden: false })}>
                <EyeOff className="size-4" aria-hidden />
                {t('occasionsPage.hide')}
              </DropdownItem>
            </DropdownContent>
          </DropdownMenu>
        </div>
      </Card>
    </li>
  );
}
