import { useState, type ReactNode } from 'react';
import { CalendarClock, Coins, Inbox, MessageCircle, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useChat, useFiles, usePosts } from '@/api/hooks';
import type { ChatMessage, PostStatus, ScheduledPost, UploadedFile } from '@/api/types';
import { formatDate, formatTime, type Lang } from '@/lib/format';
import { toast } from '@/stores/toast';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CalendarView, type CalendarEvent } from '@/components/ui/CalendarView';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { ChatPanel } from '@/components/ui/ChatPanel';
import { Checkbox, Switch } from '@/components/ui/Checkbox';
import { ConfirmDialog, Dialog, DialogClose, Drawer } from '@/components/ui/Dialog';
import { AiFailedState, EmptyState, ErrorState, NoCreditsState, NotConnectedState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { FileUploader } from '@/components/ui/FileUploader';
import { Input, Textarea } from '@/components/ui/Input';
import { Meter } from '@/components/ui/Meter';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton, SkeletonCard, SkeletonList } from '@/components/ui/Skeleton';
import { Stepper } from '@/components/ui/Stepper';
import { Table, type Column } from '@/components/ui/Table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { PageHeader } from '@/components/layout/PageHeader';
import { BrandDemo } from './BrandDemo';
import { ContrastReport } from './ContrastReport';
import { ChartDemo } from './ChartDemo';

const SECTIONS = [
  'tokens', 'typography', 'buttons', 'forms', 'feedback', 'cards', 'tabs', 'table', 'overlays', 'toasts',
  'stepper', 'uploader', 'calendar', 'chat', 'skeletons', 'empty', 'brand', 'charts', 'shell',
] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number]; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section id={`sg-${id}`} aria-labelledby={`sg-${id}-title`} className="scroll-mt-24">
      <h2 id={`sg-${id}-title`} className="mb-4 text-xl font-semibold text-foreground">
        {t(`styleguide.sections.${id}`)}
      </h2>
      {children}
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-xs font-medium text-muted-foreground">{children}</p>;
}

const SWATCHES = [
  ['primary', 'on-primary'], ['primary-soft', 'on-primary-soft'], ['accent', 'on-accent'], ['accent-soft', 'accent-text'],
  ['background', 'foreground'], ['surface', 'foreground'], ['surface-2', 'muted-foreground'], ['border', 'foreground'],
  ['border-strong', 'surface'], ['success-soft', 'on-success-soft'], ['warning-soft', 'on-warning-soft'],
  ['danger', 'on-danger'], ['danger-soft', 'on-danger-soft'], ['info-soft', 'on-info-soft'],
] as const;

const forcedHover = 'bg-primary-hover';
const forcedFocus = 'outline outline-[length:var(--focus-ring-width)] outline-offset-[var(--focus-ring-offset)] outline-ring';

export function StyleguidePage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { data: posts = [] } = usePosts();
  const { data: initialFiles = [] } = useFiles();
  const { data: initialChat = [] } = useChat();
  const [files, setFiles] = useState<UploadedFile[] | null>(null);
  const [chat, setChat] = useState<ChatMessage[] | null>(null);
  const [typing, setTyping] = useState(false);
  const [step, setStep] = useState(1);
  const [type, setType] = useState<string>();

  const fileList = files ?? initialFiles;
  const chatList = chat ?? initialChat;

  const steps = (['business', 'identity', 'audience', 'competitors', 'connect'] as const).map((id) => ({
    id,
    label: t(`styleguide.demo.steps.${id}`),
    optional: id === 'competitors' || id === 'connect',
  }));

  const toneFor: Record<PostStatus, CalendarEvent['tone']> = {
    draft: 'neutral', pending: 'warning', scheduled: 'info', published: 'success', failed: 'danger', missed: 'danger',
  };
  const events: CalendarEvent[] = posts.map((p) => ({ id: p.id, date: p.scheduledAt, label: p.caption, tone: toneFor[p.status] }));

  const columns: Column<ScheduledPost>[] = [
    { key: 'caption', header: t('styleguide.demo.colCaption'), cell: (p) => <span dir="auto" className="line-clamp-1 block">{p.caption}</span>, className: 'w-1/2' },
    { key: 'platform', header: t('styleguide.demo.colPlatform'), cell: (p) => t(`platforms.${p.platform}`) },
    {
      key: 'date',
      header: t('styleguide.demo.colDate'),
      cell: (p) => <span className="tabular whitespace-nowrap">{formatDate(p.scheduledAt, lang, { day: 'numeric', month: 'short' })} · {formatTime(p.scheduledAt, lang)}</span>,
      sortValue: (p) => p.scheduledAt,
    },
    { key: 'status', header: t('styleguide.demo.colStatus'), cell: (p) => <StatusBadge status={p.status} />, sortValue: (p) => p.status },
  ];

  const simulateUpload = (list: File[]) => {
    const added: UploadedFile[] = list.map((f) => ({
      id: crypto.randomUUID(),
      name: f.name,
      sizeBytes: f.size,
      kind: f.name.endsWith('.docx') ? 'docx' : f.name.endsWith('.csv') ? 'csv' : 'xlsx',
      status: 'uploading',
      uploadedAt: new Date().toISOString(),
    }));
    setFiles((cur) => [...added, ...(cur ?? initialFiles)]);
    const update = (status: UploadedFile['status']) =>
      setFiles((cur) => (cur ?? []).map((f) => (added.some((a) => a.id === f.id) ? { ...f, status } : f)));
    setTimeout(() => update('analyzing'), 1200);
    setTimeout(() => update('ready'), 3000);
  };

  const sendChat = (text: string) => {
    setChat((cur) => [...(cur ?? initialChat), { id: crypto.randomUUID(), role: 'user', text, createdAt: new Date().toISOString() }]);
    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      setChat((cur) => [...(cur ?? []), { id: crypto.randomUUID(), role: 'assistant', text: t('assistant.stubNote'), createdAt: new Date().toISOString() }]);
    }, 1000);
  };

  return (
    <div className="flex flex-col gap-12">
      <div>
        <PageHeader title={t('styleguide.title')} description={t('styleguide.intro')} />
        <nav aria-label={t('styleguide.toc')} className="flex flex-wrap gap-2">
          {SECTIONS.map((id) => (
            <a key={id} href={`#sg-${id}`} className="transition-ui rounded-full border border-border bg-surface px-3 py-1.5 text-sm text-foreground hover:border-border-strong">
              {t(`styleguide.sections.${id}`)}
            </a>
          ))}
        </nav>
      </div>

      <Section id="tokens">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
          {SWATCHES.map(([bg, fg]) => (
            <div key={bg} className="overflow-hidden rounded-lg border border-border bg-surface">
              <div className="grid h-16 place-items-center font-heading text-lg font-semibold" style={{ background: `var(--color-${bg})`, color: `var(--color-${fg})` }}>
                {t('common.appName')}
              </div>
              <p className="ltr-run truncate px-2 py-1.5 font-mono text-xs text-muted-foreground">--color-{bg}</p>
            </div>
          ))}
        </div>
        <ContrastReport />
      </Section>

      <Section id="typography">
        <Card className="flex flex-col gap-3">
          <p className="font-heading text-5xl font-bold leading-tight">{t('common.tagline')}</p>
          <p className="font-heading text-4xl font-bold">text-4xl · Space Grotesk</p>
          <p className="font-heading text-3xl font-semibold">text-3xl · {t('styleguide.sections.typography')}</p>
          <p className="font-heading text-2xl font-semibold">text-2xl · {t('styleguide.demo.cardTitle')}</p>
          <p className="text-lg">text-lg · {t('styleguide.demo.cardBody')}</p>
          <p className="text-base">text-base · IBM Plex Sans Arabic · {t('styleguide.demo.tabPostsBody')}</p>
          <p className="text-sm text-muted-foreground">text-sm · {t('styleguide.demo.businessNameHelp')}</p>
          <p className="tabular ltr-run text-start text-2xl font-semibold">0123456789 · 29,400 · 36%</p>
          <p className="ltr-run font-mono text-sm text-muted-foreground">IBM Plex Mono · bot_token: 71••••••••</p>
        </Card>
      </Section>

      <Section id="buttons">
        <Card className="flex flex-col gap-6">
          <div>
            <Label>{t('styleguide.states.default')}</Label>
            <div className="flex flex-wrap gap-2">
              <Button>{t('styleguide.demo.startFree')}</Button>
              <Button variant="secondary">{t('styleguide.demo.seeHow')}</Button>
              <Button variant="ghost">{t('common.cancel')}</Button>
              <Button variant="ai">
                <Sparkles className="size-4" aria-hidden />
                {t('styleguide.demo.generatePost')} · {t('common.creditCost', { count: 1 })}
              </Button>
              <Button variant="destructive">
                <Trash2 className="size-4" aria-hidden />
                {t('common.delete')}
              </Button>
            </div>
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label>{t('styleguide.states.hover')}</Label>
              <Button className={forcedHover} tabIndex={-1}>{t('styleguide.variants.primary')}</Button>
            </div>
            <div>
              <Label>{t('styleguide.states.focus')}</Label>
              <Button className={forcedFocus} tabIndex={-1}>{t('styleguide.variants.primary')}</Button>
            </div>
            <div>
              <Label>{t('styleguide.states.disabled')}</Label>
              <Button disabled>{t('styleguide.variants.primary')}</Button>
            </div>
            <div>
              <Label>{t('styleguide.states.loading')}</Label>
              <Button variant="ai" loading>{t('common.loading')}</Button>
            </div>
          </div>
          <div>
            <Label>sm · md · lg · icon</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm">{t('common.save')}</Button>
              <Button>{t('common.save')}</Button>
              <Button size="lg">{t('common.save')}</Button>
              <Button variant="secondary" size="icon" aria-label={t('common.edit')}>
                <Pencil className="size-4" aria-hidden />
              </Button>
            </div>
          </div>
        </Card>
      </Section>

      <Section id="forms">
        <Card className="grid gap-6 md:grid-cols-2">
          <Field label={t('styleguide.demo.businessName')} help={t('styleguide.demo.businessNameHelp')} required>
            {(p) => <Input {...p} defaultValue="بن وحكاية" />}
          </Field>
          <Field label={t('styleguide.demo.email')} error={t('styleguide.demo.emailError')} required>
            {(p) => <Input {...p} type="email" dir="ltr" defaultValue="kareem@" />}
          </Field>
          <Field label={t('styleguide.demo.businessType')}>
            {(p) => (
              <Select
                {...p}
                value={type}
                onValueChange={setType}
                placeholder={t('styleguide.demo.chooseType')}
                options={(['cafe', 'restaurant', 'pharmacy', 'online_store', 'services', 'other'] as const).map((v) => ({ value: v, label: t(`styleguide.demo.types.${v}`) }))}
              />
            )}
          </Field>
          <Field label={t('styleguide.demo.disabledField')}>{(p) => <Input {...p} disabled defaultValue="—" />}</Field>
          <Field label={t('styleguide.demo.description')} optional className="md:col-span-2">
            {(p) => <Textarea {...p} placeholder={t('styleguide.demo.descriptionPlaceholder')} />}
          </Field>
          <Checkbox label={t('styleguide.demo.terms')} defaultChecked />
          <Switch label={t('styleguide.demo.autopilot')} defaultChecked />
        </Card>
      </Section>

      <Section id="feedback">
        <Card className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            {(['draft', 'pending', 'scheduled', 'published', 'failed', 'missed'] as const).map((s) => (
              <StatusBadge key={s} status={s} />
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone="primary">{t('common.comingSoon')}</Badge>
            <Badge tone="accent" icon={<Sparkles className="size-3.5" aria-hidden />}>
              {t('common.aiContext')}
            </Badge>
            <Badge tone="neutral">{t('common.optional')}</Badge>
          </div>
          <Meter label={t('styleguide.demo.creditsLeft')} value={160} max={400} valueText="160 / 400" className="max-w-md" />
          <Meter label={t('styleguide.demo.creditsLeft')} value={370} max={400} valueText="370 / 400" className="max-w-md" />
        </Card>
      </Section>

      <Section id="cards">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label={t('styleguide.demo.scheduledPosts')} value={12} icon={<CalendarClock className="size-5" />} delta={0.2} deltaLabel={t('styleguide.demo.vsLastWeek')} />
          <StatCard label={t('styleguide.demo.pendingApprovals')} value={3} icon={<Inbox className="size-5" />} />
          <StatCard label={t('styleguide.demo.newMessages')} value={8} icon={<MessageCircle className="size-5" />} delta={-0.1} deltaLabel={t('styleguide.demo.vsLastWeek')} />
          <StatCard label={t('styleguide.demo.creditsLeft')} value={240} icon={<Coins className="size-5" />} />
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader title={t('styleguide.demo.cardTitle')} action={<Button variant="ghost" size="sm">{t('common.viewAll')}</Button>} />
            <p className="text-foreground">{t('styleguide.demo.cardBody')}</p>
          </Card>
          <Card>
            <Badge tone="accent" icon={<Sparkles className="size-3.5" aria-hidden />}>
              {t('common.aiContext')}
            </Badge>
            <p dir="auto" className="my-4 text-foreground">{posts[0]?.caption}</p>
            <p className="text-sm text-muted-foreground">{t('common.aiLabel')}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm">{t('common.schedule')}</Button>
              <Button size="sm" variant="secondary">{t('common.edit')}</Button>
              <Button size="sm" variant="ghost">{t('common.regenerate')}</Button>
            </div>
          </Card>
        </div>
      </Section>

      <Section id="tabs">
        <Card>
          <Tabs defaultValue="posts">
            <TabsList>
              <TabsTrigger value="posts">{t('styleguide.demo.tabPosts')}</TabsTrigger>
              <TabsTrigger value="ads">{t('styleguide.demo.tabAds')}</TabsTrigger>
              <TabsTrigger value="reels">{t('styleguide.demo.tabReels')}</TabsTrigger>
              <TabsTrigger value="hashtags">{t('styleguide.demo.tabHashtags')}</TabsTrigger>
            </TabsList>
            <TabsContent value="posts">{t('styleguide.demo.tabPostsBody')}</TabsContent>
            <TabsContent value="ads">{t('styleguide.demo.tabAdsBody')}</TabsContent>
            <TabsContent value="reels">{t('styleguide.demo.tabReelsBody')}</TabsContent>
            <TabsContent value="hashtags">{t('styleguide.demo.tabHashtagsBody')}</TabsContent>
          </Tabs>
        </Card>
      </Section>

      <Section id="table">
        <div className="flex flex-col gap-4">
          <Table columns={columns} rows={posts} rowKey={(p) => p.id} caption={t('table.caption')} />
          <Table columns={columns} rows={[]} rowKey={(p) => p.id} caption={t('table.caption')} />
        </div>
      </Section>

      <Section id="overlays">
        <Card className="flex flex-wrap gap-2">
          <Dialog
            trigger={<Button variant="secondary">{t('styleguide.demo.openDialog')}</Button>}
            title={t('styleguide.demo.dialogTitle')}
            description={t('styleguide.demo.dialogBody')}
            footer={
              <>
                <DialogClose asChild>
                  <Button variant="secondary">{t('common.cancel')}</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button>{t('common.save')}</Button>
                </DialogClose>
              </>
            }
          >
            <Field label={t('styleguide.demo.colCaption')}>{(p) => <Textarea {...p} defaultValue={posts[0]?.caption} />}</Field>
          </Dialog>
          <ConfirmDialog
            trigger={<Button variant="secondary">{t('styleguide.demo.openDestructive')}</Button>}
            title={t('styleguide.demo.deleteTitle')}
            description={t('styleguide.demo.deleteBody')}
            confirmLabel={t('styleguide.demo.deleteConfirm')}
            onConfirm={() => toast({ tone: 'success', title: t('styleguide.demo.deleteConfirm'), actionLabel: t('common.undo') })}
          />
          <Drawer trigger={<Button variant="secondary">{t('styleguide.demo.openDrawer')}</Button>} title={t('styleguide.demo.drawerTitle')} footer={<Button>{t('common.approve')}</Button>}>
            <p className="text-foreground">{t('styleguide.demo.drawerBody')}</p>
            {posts[0] && (
              <div className="mt-4 flex flex-col items-start gap-2">
                <StatusBadge status={posts[0].status} />
                <p dir="auto" className="text-foreground">{posts[0].caption}</p>
              </div>
            )}
          </Drawer>
        </Card>
      </Section>

      <Section id="toasts">
        <Card className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => toast({ tone: 'success', title: t('styleguide.demo.toastSuccess'), description: t('styleguide.demo.toastSuccessBody'), actionLabel: t('common.undo') })}>
            {t('styleguide.demo.showSuccess')}
          </Button>
          <Button variant="secondary" onClick={() => toast({ tone: 'error', title: t('styleguide.demo.toastError'), description: t('styleguide.demo.toastErrorBody') })}>
            {t('styleguide.demo.showError')}
          </Button>
          <Button variant="secondary" onClick={() => toast({ tone: 'info', title: t('styleguide.demo.toastInfo') })}>
            {t('styleguide.demo.showInfo')}
          </Button>
          <Button variant="secondary" onClick={() => toast({ tone: 'warning', title: t('styleguide.demo.toastWarning') })}>
            {t('styleguide.demo.showWarning')}
          </Button>
        </Card>
      </Section>

      <Section id="stepper">
        <Card className="flex flex-col gap-6">
          <Stepper steps={steps} current={step} />
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              {t('common.back')}
            </Button>
            <div className="flex gap-2">
              {steps[step]?.optional && (
                <Button variant="secondary" onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}>
                  {t('common.skip')}
                </Button>
              )}
              <Button onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}>{step === steps.length - 1 ? t('common.finish') : t('common.next')}</Button>
            </div>
          </div>
        </Card>
      </Section>

      <Section id="uploader">
        <Card>
          <FileUploader files={fileList} onFiles={simulateUpload} onRemove={(id) => setFiles(fileList.filter((f) => f.id !== id))} />
        </Card>
      </Section>

      <Section id="calendar">
        <CalendarView events={events} onSelectEvent={(id) => toast({ tone: 'info', title: posts.find((p) => p.id === id)?.caption ?? '' })} />
      </Section>

      <Section id="chat">
        <Card className="h-[480px]">
          <ChatPanel className="h-full" messages={chatList} onSend={sendChat} typing={typing} />
        </Card>
      </Section>

      <Section id="skeletons">
        <LoadingRegion className="grid gap-4 md:grid-cols-3">
          <SkeletonCard />
          <div className="rounded-lg border border-border bg-surface p-5">
            <SkeletonList rows={3} />
          </div>
          <div className="rounded-lg border border-border bg-surface p-5">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="mt-3 h-3.5 w-1/2" />
          </div>
        </LoadingRegion>
      </Section>

      <Section id="empty">
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <EmptyState
              icon={<CalendarClock className="size-6" />}
              title={t('styleguide.demo.emptyTitle')}
              description={t('styleguide.demo.emptyBody')}
              action={
                <Button variant="ai">
                  <Sparkles className="size-4" aria-hidden />
                  {t('styleguide.demo.emptyAction')}
                </Button>
              }
            />
          </Card>
          <Card>
            <ErrorState onRetry={() => undefined} />
          </Card>
          <Card>
            <AiFailedState onRetry={() => undefined} />
          </Card>
          <Card>
            <NoCreditsState />
          </Card>
          <Card className="md:col-span-2">
            <NotConnectedState />
          </Card>
        </div>
      </Section>

      <Section id="brand">
        <BrandDemo />
      </Section>

      <Section id="charts">
        <ChartDemo />
      </Section>

      <Section id="shell">
        <Card>
          <p className="text-foreground">{t('styleguide.demo.shellNote')}</p>
        </Card>
      </Section>
    </div>
  );
}
