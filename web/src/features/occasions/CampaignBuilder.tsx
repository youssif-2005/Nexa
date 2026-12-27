import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarCheck, Check, Gift, ImageIcon, Info, Lock, Megaphone, PartyPopper, PlugZap, RefreshCw, Send, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { api, ApiError } from '@/api/client';
import { errorText } from '@/app/apiErrors';
import { queryKeys, useOccasionCampaign, useOccasions, useOccasionSettings, useTelegramConnected } from '@/api/hooks';
import { campaignCost, type OccasionCampaign, type OccasionView } from '@/api/types';
import { AiProgress } from '@/components/ui/AiProgress';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { useWhen } from '@/lib/useWhen';
import { ImageThumb } from '@/features/images/ImageCard';
import { Countdown, OccasionDate, SensitiveBadge, TypeIcon } from './parts';

const pad = (n: number) => String(n).padStart(2, '0');
const dateValue = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const timeValue = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function CampaignBuilder() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const occasions = useOccasions();
  const o = occasions.data?.find((x) => x.id === id);

  return (
    <div className="flex flex-col gap-6">
      <Link to="/app/occasions" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowRight className="rtl-flip size-4 rotate-180" aria-hidden />
        {t('occasionsPage.builder.back')}
      </Link>
      {occasions.isLoading ? <Skeleton className="h-32" /> : !o ? <EmptyState headingLevel={1} icon={<PartyPopper className="size-6" />} title={t('occasionsPage.builder.notFound')} description={t('occasionsPage.emptyBody')} /> : <Builder o={o} />}
    </div>
  );
}

function Builder({ o }: { o: OccasionView }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const settings = useOccasionSettings();
  const telegram = useTelegramConnected();
  const campaign = useOccasionCampaign(o.id);
  const name = t(o.nameKey);
  const [draft, setDraft] = useState<OccasionCampaign | null>(null);
  const [preparing, setPreparing] = useState(false);

  useEffect(() => {
    if (campaign.data) setDraft(campaign.data);
  }, [campaign.data]);

  const prepare = async () => {
    setPreparing(true);
    try {
      const made = await api.occasions.prepare(o.id);
      queryClient.setQueryData([...queryKeys.occasions, 'campaign', o.id], made);
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
      void queryClient.invalidateQueries({ queryKey: queryKeys.occasions, exact: true });
    } catch (e) {
      toast({ tone: 'error', title: e instanceof ApiError && e.code === 'no_credits' ? t('occasionsPage.builder.noCredits') : errorText(e) });
    } finally {
      setPreparing(false);
    }
  };

  return (
    <>
      <header className="flex flex-wrap items-start gap-4">
        <TypeIcon type={o.type} className="size-14" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-bold text-foreground md:text-3xl">{name}</h1>
            <Countdown days={o.daysLeft} />
          </div>
          <OccasionDate occasion={o} />
          {o.sensitive && (
            <div className="mt-2">
              <SensitiveBadge />
            </div>
          )}
        </div>
      </header>

      {o.status === 'scheduled' ? (
        <EmptyState
          icon={<CalendarCheck className="size-6" />}
          tone="accent"
          title={t('occasionsPage.builder.alreadyScheduled')}
          description={t('occasionsPage.builder.alreadyScheduledBody')}
          action={
            <Button asChild>
              <Link to="/app/scheduler">{t('occasionsPage.builder.openScheduler')}</Link>
            </Button>
          }
        />
      ) : preparing || (campaign.isLoading && o.status === 'ready') ? (
        <Card>
          <AiProgress title={t('occasionsPage.builder.preparing', { name })} stages={t('occasionsPage.builder.stages', { returnObjects: true }) as string[]} duration={preparing ? 2600 : 1800} />
        </Card>
      ) : campaign.isLoading ? (
        <Skeleton className="h-64" />
      ) : !draft ? (
        <EmptyState
          icon={<Sparkles className="size-6" />}
          tone="accent"
          title={t('occasionsPage.builder.notPreparedTitle')}
          description={o.daysLeft > (settings.data?.leadDays ?? 14) ? t('occasionsPage.builder.notPreparedBody', { n: formatNumber(settings.data?.leadDays ?? 14, lang) }) : t('occasionsPage.builder.notPreparedSoon')}
          action={
            <Button variant="ai" onClick={() => void prepare()}>
              <Sparkles className="size-5" aria-hidden />
              {t('occasionsPage.builder.prepareNow', { cost: t('common.creditCost', { count: campaignCost }) })}
            </Button>
          }
        />
      ) : (
        <Editor o={o} draft={draft} setDraft={setDraft} telegramMissing={telegram.data === false} onDone={() => navigate('/app/occasions')} />
      )}
    </>
  );
}

function Editor({ o, draft, setDraft, telegramMissing, onDone }: { o: OccasionView; draft: OccasionCampaign; setDraft: (c: OccasionCampaign) => void; telegramMissing: boolean; onDone: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const when = useWhen();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const name = t(o.nameKey);
  const [busy, setBusy] = useState<'offer' | 'greeting' | 'image' | 'approve' | 'ignore' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const patch = (p: Partial<OccasionCampaign>) => setDraft({ ...draft, ...p });
  const clearError = (k: string) => setErrors((e) => ({ ...e, [k]: '' }));

  const regenerate = async (piece: 'offer' | 'greeting' | 'image') => {
    setBusy(piece);
    try {
      const r = await api.occasions.regenerate(o.id, piece);
      if (r.offer && r.announcement) patch({ offer: r.offer, announcement: { ...draft.announcement, text: r.announcement.text } });
      else if (r.greeting) patch({ greeting: { ...draft.greeting, text: r.greeting.text } });
      else if (r.image) patch({ greeting: { ...draft.greeting, image: r.image } });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const setWhen = (key: 'greeting' | 'announcement', part: 'date' | 'time', value: string) => {
    const cur = draft[key].scheduledAt;
    const date = part === 'date' ? value : dateValue(cur);
    const time = part === 'time' ? value : timeValue(cur);
    const at = new Date(`${date}T${time}`);
    if (Number.isNaN(at.getTime())) return;
    patch({ [key]: { ...draft[key], scheduledAt: at.toISOString() } } as Partial<OccasionCampaign>);
    clearError(`${key}When`);
  };

  const approve = async () => {
    const e: Record<string, string> = {};
    if (!draft.greeting.text.trim()) e.greeting = t('occasionsPage.builder.textRequired');
    if (new Date(draft.greeting.scheduledAt).getTime() <= Date.now()) e.greetingWhen = t('occasionsPage.builder.pastError');
    if (draft.includeOffer) {
      if (!draft.offer.title.trim()) e.offerTitle = t('occasionsPage.builder.titleRequired');
      if (!draft.announcement.text.trim()) e.announcement = t('occasionsPage.builder.textRequired');
      if (new Date(draft.announcement.scheduledAt).getTime() <= Date.now()) e.announcementWhen = t('occasionsPage.builder.pastError');
    }
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy('approve');
    try {
      const made = await api.occasions.approve({ ...draft, greeting: { ...draft.greeting, text: draft.greeting.text.trim() }, announcement: { ...draft.announcement, text: draft.announcement.text.trim() } });
      for (const key of [queryKeys.occasions, queryKeys.posts, queryKeys.dashboard, queryKeys.images]) void queryClient.invalidateQueries({ queryKey: key });
      queryClient.removeQueries({ queryKey: [...queryKeys.occasions, 'campaign', o.id] });
      toast({ tone: 'success', title: t('occasionsPage.builder.approved', { name }), description: t('occasionsPage.builder.approvedBody', { n: formatNumber(made.length, lang) }), actionLabel: t('occasionsPage.builder.openScheduler'), onAction: () => navigate('/app/scheduler') });
      onDone();
    } catch (e) {
      toast({ tone: 'error', title: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const ignore = async () => {
    setBusy('ignore');
    try {
      await api.occasions.setPref(o.id, { ignored: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.occasions });
      toast({ tone: 'info', title: t('occasionsPage.builder.ignored', { name }), actionLabel: t('occasionsPage.undo'), onAction: () => void api.occasions.setPref(o.id, { ignored: false }).then(() => queryClient.invalidateQueries({ queryKey: queryKeys.occasions })) });
      onDone();
    } finally {
      setBusy(null);
    }
  };

  const typeName = t(`occasionsPage.types.${o.type}`);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        {draft.preparedBy === 'auto' && (
          <p className="flex items-start gap-2 rounded-md bg-accent-soft p-3 text-sm text-accent-text">
            <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('occasionsPage.builder.autoNote')}
          </p>
        )}
        {o.sensitive && (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('occasionsPage.builder.sensitiveNote', { type: lang === 'en' ? typeName.toLowerCase() : typeName })}
          </p>
        )}
        {telegramMissing && (
          <p className="flex items-start gap-2 rounded-md bg-surface-2 p-3 text-sm text-muted-foreground">
            <PlugZap className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('occasionsPage.builder.notConnected')}
          </p>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        {/* Offer */}
        <Piece icon={<Gift className="size-5" />} title={t('occasionsPage.builder.offer')} action={draft.includeOffer && <RegenButton busy={busy === 'offer'} onClick={() => void regenerate('offer')} label={t('occasionsPage.builder.regenerate')} />}>
          <Switch label={t('occasionsPage.builder.includeOffer')} checked={draft.includeOffer} onCheckedChange={(v) => patch({ includeOffer: v })} />
          {draft.includeOffer ? (
            <>
              <Field label={t('occasionsPage.builder.offerTitle')} error={errors.offerTitle}>
                {(c) => (
                  <Input
                    {...c}
                    dir="auto"
                    value={draft.offer.title}
                    onChange={(e) => {
                      patch({ offer: { ...draft.offer, title: e.target.value } });
                      clearError('offerTitle');
                    }}
                  />
                )}
              </Field>
              <Field label={t('occasionsPage.builder.offerDetails')}>
                {(c) => <Textarea {...c} dir="auto" rows={3} value={draft.offer.details} onChange={(e) => patch({ offer: { ...draft.offer, details: e.target.value } })} />}
              </Field>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t('occasionsPage.builder.offerOff')}</p>
          )}
        </Piece>

        {/* Greeting */}
        <Piece icon={<PartyPopper className="size-5" />} title={t('occasionsPage.builder.greeting')} action={<RegenButton busy={busy === 'greeting'} onClick={() => void regenerate('greeting')} label={t('occasionsPage.builder.regenerate')} />}>
          {draft.greeting.image ? (
            <div className="relative">
              <ImageThumb image={draft.greeting.image} className="rounded-md border border-border" />
              <span className="sr-only">{t('occasionsPage.builder.imageAlt', { text: draft.greeting.image.prompt })}</span>
              <Button variant="secondary" size="sm" className="absolute bottom-2 end-2 shadow-md" loading={busy === 'image'} onClick={() => void regenerate('image')}>
                <ImageIcon className="size-4" aria-hidden />
                {t('occasionsPage.builder.regenerateImage')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-border-strong bg-surface-2 p-4">
              <p className="text-sm text-foreground">{t('occasionsPage.builder.noImage')}</p>
              <Button variant="secondary" size="sm" loading={busy === 'image'} onClick={() => void regenerate('image')}>
                <ImageIcon className="size-4" aria-hidden />
                {t('occasionsPage.builder.makeImage')}
              </Button>
            </div>
          )}
          <Field label={t('occasionsPage.builder.postText')} error={errors.greeting}>
            {(c) => (
              <Textarea
                {...c}
                dir="auto"
                rows={5}
                value={draft.greeting.text}
                onChange={(e) => {
                  patch({ greeting: { ...draft.greeting, text: e.target.value } });
                  clearError('greeting');
                }}
              />
            )}
          </Field>
          <WhenFields iso={draft.greeting.scheduledAt} error={errors.greetingWhen} onChange={(part, v) => setWhen('greeting', part, v)} />
        </Piece>

        {/* Announcement */}
        <Piece icon={<Megaphone className="size-5" />} title={t('occasionsPage.builder.announcement')} muted={!draft.includeOffer}>
          {draft.includeOffer ? (
            <>
              <Field label={t('occasionsPage.builder.postText')} error={errors.announcement}>
                {(c) => (
                  <Textarea
                    {...c}
                    dir="auto"
                    rows={6}
                    value={draft.announcement.text}
                    onChange={(e) => {
                      patch({ announcement: { ...draft.announcement, text: e.target.value } });
                      clearError('announcement');
                    }}
                  />
                )}
              </Field>
              <WhenFields iso={draft.announcement.scheduledAt} error={errors.announcementWhen} onChange={(part, v) => setWhen('announcement', part, v)} />
            </>
          ) : (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('occasionsPage.builder.announcementOff')}
            </p>
          )}
        </Piece>
      </div>

      {/* Summary + one primary action */}
      <Card className="flex flex-col gap-4 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-foreground">{t('occasionsPage.builder.summary')}</h2>
          <ul className="mt-1 flex flex-col gap-1 text-sm text-muted-foreground">
            {draft.includeOffer && (
              <li className="flex items-center gap-1.5">
                <Megaphone className="size-4 shrink-0" aria-hidden />
                {t('occasionsPage.builder.summaryAnnouncement', { when: when(draft.announcement.scheduledAt) })}
              </li>
            )}
            <li className="flex items-center gap-1.5">
              <PartyPopper className="size-4 shrink-0" aria-hidden />
              {t('occasionsPage.builder.summaryGreeting', { when: when(draft.greeting.scheduledAt) })}
            </li>
            <li className="flex items-center gap-1.5">
              <Send className="rtl-flip size-4 shrink-0" aria-hidden />
              {t('occasionsPage.builder.platform')}
            </li>
          </ul>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" loading={busy === 'ignore'} disabled={!!busy} onClick={() => void ignore()}>
            <X className="size-4" aria-hidden />
            {t('occasionsPage.builder.ignore')}
          </Button>
          <Button loading={busy === 'approve'} disabled={!!busy} onClick={() => void approve()}>
            <Check className="size-5" aria-hidden />
            {t('occasionsPage.builder.approve')}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function Piece({ icon, title, action, muted, children }: { icon: React.ReactNode; title: string; action?: React.ReactNode; muted?: boolean; children: React.ReactNode }) {
  return (
    <Card className={cn('flex flex-col gap-4', muted && 'bg-surface-2')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-foreground">
          <span className="text-primary" aria-hidden>
            {icon}
          </span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function RegenButton({ busy, onClick, label }: { busy: boolean; onClick: () => void; label: string }) {
  return (
    <Button variant="ghost" size="sm" loading={busy} onClick={onClick}>
      <RefreshCw className="size-4" aria-hidden />
      {label}
    </Button>
  );
}

function WhenFields({ iso, error, onChange }: { iso: string; error?: string; onChange: (part: 'date' | 'time', value: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label={t('occasionsPage.builder.date')} error={error}>
        {(c) => <Input {...c} type="date" value={dateValue(iso)} min={dateValue(new Date().toISOString())} onChange={(e) => onChange('date', e.target.value)} />}
      </Field>
      <Field label={t('occasionsPage.builder.time')}>
        {(c) => <Input {...c} type="time" value={timeValue(iso)} onChange={(e) => onChange('time', e.target.value)} />}
      </Field>
    </div>
  );
}
