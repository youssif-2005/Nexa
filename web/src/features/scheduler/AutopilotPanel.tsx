import { useEffect, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bot, ChevronDown, Info, Minus, Plus, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { api, ApiError } from '@/api/client';
import { errorText } from '@/app/apiErrors';
import { queryKeys, useAutopilot, useCredits, useFacebook } from '@/api/hooks';
import type { AutopilotMode, AutopilotSettings } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox, Switch } from '@/components/ui/Checkbox';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { Dialog } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { useClock, useDayName } from './parts';

const modes: AutopilotMode[] = ['manual', 'approval', 'auto'];
/** Egypt's week starts on Saturday. */
const weekOrder = [6, 0, 1, 2, 3, 4, 5];

export function AutopilotPanel({ onShowApprovals }: { onShowApprovals: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const saved = useAutopilot();
  const credits = useCredits();
  const facebookReady = !!useFacebook().data?.ready;
  const dayName = useDayName();
  const clock = useClock();
  const id = useId();

  const [draft, setDraft] = useState<AutopilotSettings>();
  const [open, setOpen] = useState(false);
  const [confirmAuto, setConfirmAuto] = useState(false);
  const [newTime, setNewTime] = useState('13:00');
  const [daysError, setDaysError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [planning, setPlanning] = useState(false);

  useEffect(() => {
    if (saved.data) {
      setDraft(saved.data);
      if (!saved.data.configured) setOpen(true);
    }
  }, [saved.data]);

  if (!saved.data || !draft) return <Skeleton className="h-28" />;

  const left = credits.data ? credits.data.total - credits.data.used : undefined;
  const set = (patch: Partial<AutopilotSettings>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved.data);

  const persist = async (next: AutopilotSettings) => {
    const result = await api.autopilot.update(next);
    queryClient.setQueryData(queryKeys.autopilot, result);
    void queryClient.invalidateQueries({ queryKey: queryKeys.posts });
    return result;
  };

  const save = async () => {
    if (!draft.days.length) {
      setDaysError(t('scheduler.autopilot.daysRequired'));
      return;
    }
    setSaving(true);
    try {
      await persist({ ...draft, configured: true });
      toast({ tone: 'success', title: t('scheduler.autopilot.saved') });
      setOpen(false);
    } catch (e) {
      toast({ tone: 'error', title: errorText(e) });
    } finally {
      setSaving(false);
    }
  };

  /** Pause applies at once: the owner expects it to stop publishing right away. */
  const togglePause = async (paused: boolean) => {
    const next = { ...saved.data!, paused };
    set({ paused });
    try {
      await persist(next);
    } catch (e) {
      set({ paused: !paused });
      toast({ tone: 'error', title: errorText(e) });
    }
  };

  const pickMode = (mode: AutopilotMode) => {
    if (mode === 'auto' && draft.mode !== 'auto') setConfirmAuto(true);
    else set({ mode });
  };

  const plan = async () => {
    setPlanning(true);
    try {
      const made = await api.autopilot.generatePlan();
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
      if (!made.length) {
        toast({ tone: 'info', title: t('scheduler.autopilot.planEmpty') });
        return;
      }
      const mode = saved.data!.mode;
      const next = mode === 'approval' ? t('scheduler.autopilot.planDoneApproval') : mode === 'manual' ? t('scheduler.autopilot.planDoneManual') : t('scheduler.autopilot.planDoneAuto');
      toast({
        tone: 'success',
        title: t('scheduler.autopilot.planDone', { n: formatNumber(made.length, lang) }),
        description: next,
        ...(mode === 'approval' ? { actionLabel: t('scheduler.tabs.approvals'), onAction: onShowApprovals } : {}),
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'no_credits') toast({ tone: 'error', title: t('scheduler.autopilot.noCredits') });
      else if (e instanceof ApiError && e.code === 'not_ready') toast({ tone: 'info', title: t('scheduler.autopilot.planSoon') });
      else if (e instanceof ApiError && e.message !== e.code) toast({ tone: 'info', title: e.message }); // already planned, paused...
      else throw e;
    } finally {
      setPlanning(false);
    }
  };

  const addTime = () => {
    if (!newTime || draft.times.includes(newTime)) return;
    set({ times: [...draft.times, newTime].sort() });
  };

  const cost = t('common.creditCost', { count: saved.data.postsPerWeek, n: formatNumber(saved.data.postsPerWeek, lang) });
  const summary = saved.data.paused
    ? t('scheduler.autopilot.pausedSummary')
    : t('scheduler.autopilot.summary', { mode: t(`scheduler.autopilot.modes.${saved.data.mode}`), n: formatNumber(saved.data.postsPerWeek, lang) });

  return (
    <Card className="p-0">
      {/* Header: always visible, so pause and the weekly plan are one click away. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-full', saved.data.paused ? 'bg-surface-2 text-muted-foreground' : 'bg-accent-soft text-accent-text')} aria-hidden>
          <Bot className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-foreground">{t('scheduler.autopilot.title')}</h2>
          <p className="text-sm text-muted-foreground">{saved.data.configured ? summary : t('scheduler.autopilot.setupHint')}</p>
        </div>
        {saved.data.configured && (
          <div className="flex flex-wrap items-center gap-3">
            <Switch label={t('scheduler.autopilot.pause')} checked={saved.data.paused} onCheckedChange={(v) => void togglePause(v)} />
            <Button variant="ai" size="sm" loading={planning} disabled={saved.data.paused || (left !== undefined && left < saved.data.postsPerWeek)} onClick={() => void plan()}>
              <Sparkles className="size-4" aria-hidden />
              {planning ? t('scheduler.autopilot.planning') : t('scheduler.autopilot.plan', { cost })}
            </Button>
          </div>
        )}
        {saved.data.configured && (
          <Button variant="ghost" size="sm" aria-expanded={open} aria-controls={`${id}-settings`} onClick={() => setOpen((o) => !o)}>
            {open ? t('scheduler.autopilot.collapse') : t('scheduler.autopilot.expand')}
            <ChevronDown className={cn('transition-ui size-4', open && 'rotate-180')} aria-hidden />
          </Button>
        )}
      </div>

      {open && (
        <div id={`${id}-settings`} className="flex flex-col gap-6 border-t border-border p-4 sm:p-5">
          <fieldset>
            <legend className="mb-3 font-semibold text-foreground">{t('scheduler.autopilot.modeLegend')}</legend>
            <div className="grid gap-3 md:grid-cols-3">
              {modes.map((m) => {
                const selected = draft.mode === m;
                return (
                  <label
                    key={m}
                    className={cn(
                      'transition-ui relative flex cursor-pointer flex-col gap-1.5 rounded-lg border p-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-ring-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                      selected ? 'border-primary bg-primary-soft' : 'border-border hover:bg-surface-2',
                    )}
                  >
                    <input type="radio" name={`${id}-mode`} value={m} checked={selected} onChange={() => pickMode(m)} className="sr-only" />
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={cn('grid size-5 place-items-center rounded-full border-2', selected ? 'border-primary' : 'border-border-strong')} aria-hidden>
                        {selected && <span className="size-2.5 rounded-full bg-primary" />}
                      </span>
                      <span className="font-semibold text-foreground">{t(`scheduler.autopilot.modes.${m}`)}</span>
                      {m === 'approval' && <Badge tone="success">{t('scheduler.autopilot.recommended')}</Badge>}
                      {m === 'auto' && <AlertTriangle className="size-4 text-on-warning-soft" aria-hidden />}
                    </span>
                    <span className="text-sm text-muted-foreground">{t(`scheduler.autopilot.modeBody.${m}`)}</span>
                  </label>
                );
              })}
            </div>
            <p className="mt-3 flex items-start gap-2 rounded-md bg-info-soft p-3 text-sm text-on-info-soft">
              <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('scheduler.autopilot.sensitiveNote')}
            </p>
          </fieldset>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <span id={`${id}-freq`} className="font-semibold text-foreground">
                {t('scheduler.autopilot.frequency')}
              </span>
              <div className="flex items-center gap-3" role="group" aria-labelledby={`${id}-freq`}>
                <Button variant="secondary" size="icon-sm" aria-label={t('scheduler.autopilot.decrease')} disabled={draft.postsPerWeek <= 1} onClick={() => set({ postsPerWeek: draft.postsPerWeek - 1 })}>
                  <Minus className="size-4" aria-hidden />
                </Button>
                <output className="tabular min-w-20 text-center font-semibold text-foreground" aria-live="polite">
                  {t('scheduler.autopilot.frequencyValue', { n: formatNumber(draft.postsPerWeek, lang), count: draft.postsPerWeek })}
                </output>
                <Button variant="secondary" size="icon-sm" aria-label={t('scheduler.autopilot.increase')} disabled={draft.postsPerWeek >= 14} onClick={() => set({ postsPerWeek: draft.postsPerWeek + 1 })}>
                  <Plus className="size-4" aria-hidden />
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-semibold text-foreground">{t('scheduler.autopilot.platforms')}</span>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(['telegram', 'facebook'] as const).map((p) => (
                  <Checkbox
                    key={p}
                    label={t(`platforms.${p}`)}
                    checked={draft.platforms.includes(p)}
                    disabled={p === 'facebook' && !facebookReady && !draft.platforms.includes('facebook')}
                    onCheckedChange={(v) => set({ platforms: v ? [...draft.platforms.filter((x) => x !== p), p] : draft.platforms.filter((x) => x !== p) })}
                  />
                ))}
                {(['instagram'] as const).map((p) => (
                  <span key={p} className="inline-flex items-center gap-2">
                    <Checkbox label={t(`platforms.${p}`)} checked={false} disabled />
                    <Badge tone="neutral">{t('scheduler.autopilot.soon')}</Badge>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <ChoiceGroup
            legend={t('scheduler.autopilot.days')}
            multiple
            options={weekOrder.map((d) => ({ value: String(d), label: dayName(d) }))}
            value={draft.days.map(String)}
            error={daysError}
            onChange={(v) => {
              set({ days: v.map(Number) });
              setDaysError(undefined);
            }}
          />

          <div className="flex flex-col gap-2">
            <span id={`${id}-times`} className="font-semibold text-foreground">
              {t('scheduler.autopilot.times')}
            </span>
            <ul className="flex flex-wrap gap-2" aria-labelledby={`${id}-times`}>
              {draft.times.map((tm) => (
                <li key={tm} className="tabular inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 ps-3 text-sm text-foreground">
                  {clock(tm)}
                  <button
                    type="button"
                    className="transition-ui grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground"
                    aria-label={t('scheduler.autopilot.removeTime', { time: clock(tm) })}
                    disabled={draft.times.length <= 1}
                    onClick={() => set({ times: draft.times.filter((x) => x !== tm) })}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2">
              <Input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} className="w-36" aria-label={t('scheduler.autopilot.addTime')} />
              <Button variant="secondary" size="sm" onClick={addTime} disabled={draft.times.length >= 4}>
                <Plus className="size-4" aria-hidden />
                {t('scheduler.autopilot.addTime')}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
            {saved.data.configured && (
              <Button
                variant="secondary"
                onClick={() => {
                  setDraft(saved.data);
                  setOpen(false);
                }}
              >
                {t('common.cancel')}
              </Button>
            )}
            <Button loading={saving} disabled={saved.data.configured && !dirty} onClick={() => void save()}>
              {t('scheduler.autopilot.save')}
            </Button>
          </div>
        </div>
      )}

      <Dialog
        open={confirmAuto}
        onOpenChange={setConfirmAuto}
        title={t('scheduler.autopilot.confirmTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmAuto(false)}>
              {t('scheduler.autopilot.keepApproval')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                set({ mode: 'auto', autoConfirmed: true }); // stored on the server with its time
                setConfirmAuto(false);
              }}
            >
              {t('scheduler.autopilot.confirmAction')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="flex items-start gap-2 rounded-md bg-warning-soft p-3 text-on-warning-soft">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
            {t('scheduler.autopilot.confirmBody')}
          </p>
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('scheduler.autopilot.sensitiveNote')}
          </p>
        </div>
      </Dialog>
    </Card>
  );
}
