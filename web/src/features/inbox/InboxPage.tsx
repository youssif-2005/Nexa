import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Bot, Camera, CheckCircle2, Download, Hand, Inbox, MessageCircle, Phone, Plus, Send, Trash2, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber, formatTime } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys, useChatbot, useInbox, useNotifyList, useTelegram } from '@/api/hooks';
import type { ChatbotSettings, ChatMessage, InboxChannel, InboxConversation } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChatPanel } from '@/components/ui/ChatPanel';
import { Switch } from '@/components/ui/Checkbox';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { useWhen } from '@/features/dashboard/widgets';
import { TelegramSetup as TelegramCard } from '@/features/integrations/TelegramSetup';

export function InboxPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'inbox' ? 'inbox' : 'bot';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('inboxPage.title')} description={t('inboxPage.description')} />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'bot' ? {} : { tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="bot">
            <Bot className="size-4" aria-hidden />
            {t('inboxPage.tabs.bot')}
          </TabsTrigger>
          <TabsTrigger value="inbox">
            <Inbox className="size-4" aria-hidden />
            {t('inboxPage.tabs.inbox')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="bot" className="mt-6">
          <BotSetup />
        </TabsContent>
        <TabsContent value="inbox" className="mt-6">
          <InboxPreview />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------- Chatbot setup ----------

function BotSetup() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const saved = useChatbot();
  const telegram = useTelegram();
  const [draft, setDraft] = useState<ChatbotSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (saved.data && !draft) setDraft(saved.data);
  }, [saved.data, draft]);

  const dirty = useMemo(() => !!draft && !!saved.data && JSON.stringify(draft) !== JSON.stringify(saved.data), [draft, saved.data]);
  if (!draft || telegram.isLoading) return <SkeletonCard />;

  const patch = (p: Partial<ChatbotSettings>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const connected = !!telegram.data?.connected;

  const save = async () => {
    setSaving(true);
    try {
      const next = await api.chatbot.save(draft);
      queryClient.setQueryData(queryKeys.chatbot, next);
      toast({ tone: 'success', title: t('inboxPage.bot.saved') });
    } finally {
      setSaving(false);
    }
  };

  const importInfo = async () => {
    setImporting(true);
    try {
      const info = await api.chatbot.importInfo();
      // Fill only what's empty, never overwrite what the owner wrote.
      patch({ location: draft.location.trim() || info.location || '', menu: draft.menu.trim() || info.menu || '' });
      toast({ tone: 'success', title: t('inboxPage.bot.imported') });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-w-0 flex-col gap-6">
        <TelegramCard />

        <Card className="flex flex-wrap items-center gap-4">
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-full', draft.enabled && connected ? 'bg-success-soft text-on-success-soft' : 'bg-surface-2 text-muted-foreground')} aria-hidden>
            <Bot className="size-5" />
          </span>
          <div className="min-w-48 flex-1">
            <p className="font-semibold text-foreground">{t('inboxPage.bot.enabledTitle')}</p>
            <p className="text-sm text-muted-foreground">{connected ? t(draft.enabled ? 'inboxPage.bot.enabledOn' : 'inboxPage.bot.enabledOff') : t('inboxPage.bot.needsTelegram')}</p>
          </div>
          <Switch label={t('inboxPage.bot.enabledLabel')} checked={draft.enabled && connected} disabled={!connected} onCheckedChange={(enabled) => patch({ enabled })} />
        </Card>

        <Card className="flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-foreground">{t('inboxPage.bot.infoTitle')}</h2>
              <p className="text-sm text-muted-foreground">{t('inboxPage.bot.infoHelp')}</p>
            </div>
            <Button variant="secondary" size="sm" loading={importing} onClick={() => void importInfo()}>
              <Download className="size-4" aria-hidden />
              {t('inboxPage.bot.import')}
            </Button>
          </div>
          <Field label={t('inboxPage.bot.hours')} help={t('inboxPage.bot.hoursHelp')}>
            {(a) => <Textarea {...a} rows={2} dir="auto" value={draft.hours} onChange={(e) => patch({ hours: e.target.value })} placeholder={t('inboxPage.bot.hoursPlaceholder')} />}
          </Field>
          <Field label={t('inboxPage.bot.location')}>
            {(a) => <Textarea {...a} rows={2} dir="auto" value={draft.location} onChange={(e) => patch({ location: e.target.value })} placeholder={t('inboxPage.bot.locationPlaceholder')} />}
          </Field>
          <Field label={t('inboxPage.bot.menu')} help={t('inboxPage.bot.menuHelp')}>
            {(a) => <Textarea {...a} rows={5} dir="auto" value={draft.menu} onChange={(e) => patch({ menu: e.target.value })} placeholder={t('inboxPage.bot.menuPlaceholder')} />}
          </Field>
          <FaqEditor faqs={draft.faqs} onChange={(faqs) => patch({ faqs })} />
        </Card>

        <Card className="flex flex-col gap-5">
          <h2 className="text-lg font-semibold text-foreground">{t('inboxPage.bot.behaviorTitle')}</h2>
          <ChoiceGroup
            legend={t('inboxPage.bot.tone')}
            value={draft.tone}
            onChange={(v) => patch({ tone: v as ChatbotSettings['tone'] })}
            options={(['friendly', 'formal', 'youthful', 'premium'] as const).map((v) => ({ value: v, label: t(`onboarding.tones.${v}`) }))}
          />
          <ChoiceGroup
            legend={t('inboxPage.bot.fallback')}
            value={draft.fallback}
            onChange={(v) => patch({ fallback: v as ChatbotSettings['fallback'] })}
            options={[
              { value: 'handover', label: t('inboxPage.bot.fallbackHandover'), description: t('inboxPage.bot.fallbackHandoverBody') },
              { value: 'collect', label: t('inboxPage.bot.fallbackCollect'), description: t('inboxPage.bot.fallbackCollectBody') },
            ]}
          />
          {draft.fallback === 'handover' && (
            <Field label={t('inboxPage.bot.handoverMessage')}>
              {(a) => <Input {...a} dir="auto" value={draft.handoverMessage} onChange={(e) => patch({ handoverMessage: e.target.value })} />}
            </Field>
          )}
        </Card>

        <div className={cn('sticky bottom-20 z-[var(--z-sticky)] flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3 shadow-lg md:bottom-4', !dirty && 'hidden')} role="region" aria-label={t('inboxPage.bot.unsaved')}>
          <p className="flex-1 text-sm font-medium text-foreground">{t('inboxPage.bot.unsaved')}</p>
          <Button variant="ghost" size="sm" onClick={() => setDraft(saved.data ?? null)}>
            {t('inboxPage.bot.discard')}
          </Button>
          <Button size="sm" loading={saving} onClick={() => void save()}>
            {t('inboxPage.bot.save')}
          </Button>
        </div>
      </div>

      <div className="lg:sticky lg:top-[calc(var(--topbar-height)+1.5rem)] lg:self-start">
        <TestChat settings={draft} />
      </div>
    </div>
  );
}

function FaqEditor({ faqs, onChange }: { faqs: ChatbotSettings['faqs']; onChange: (f: ChatbotSettings['faqs']) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const set = (id: string, p: Partial<ChatbotSettings['faqs'][number]>) => onChange(faqs.map((f) => (f.id === id ? { ...f, ...p } : f)));
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium text-foreground">{t('inboxPage.bot.faqs')}</legend>
      {faqs.length === 0 && <p className="text-sm text-muted-foreground">{t('inboxPage.bot.faqsEmpty')}</p>}
      {faqs.map((f, i) => (
        <div key={f.id} className="flex flex-col gap-2 rounded-lg border border-border bg-surface-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-muted-foreground">{t('inboxPage.bot.faqN', { n: formatNumber(i + 1, lang) })}</span>
            <Button variant="ghost" size="icon-sm" aria-label={t('inboxPage.bot.faqRemove', { n: formatNumber(i + 1, lang) })} onClick={() => onChange(faqs.filter((x) => x.id !== f.id))}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
          <Field label={t('inboxPage.bot.faqQ')}>{(a) => <Input {...a} dir="auto" value={f.q} onChange={(e) => set(f.id, { q: e.target.value })} />}</Field>
          <Field label={t('inboxPage.bot.faqA')}>{(a) => <Textarea {...a} rows={2} dir="auto" value={f.a} onChange={(e) => set(f.id, { a: e.target.value })} />}</Field>
        </div>
      ))}
      <Button variant="secondary" size="sm" className="self-start" disabled={faqs.length >= 20} onClick={() => onChange([...faqs, { id: `f_${Date.now()}`, q: '', a: '' }])}>
        <Plus className="size-4" aria-hidden />
        {t('inboxPage.bot.faqAdd')}
      </Button>
    </fieldset>
  );
}

let seq = 0;
const nid = () => `t${Date.now()}_${++seq}`;

/** Live test: the bot answers from what is on screen now, saved or not. */
function TestChat({ settings }: { settings: ChatbotSettings }) {
  const { t } = useTranslation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typing, setTyping] = useState(false);
  const latest = useRef(settings);
  latest.current = settings;

  const send = async (text: string) => {
    setMessages((m) => [...m, { id: nid(), role: 'user', text, createdAt: new Date().toISOString() }]);
    setTyping(true);
    try {
      const a = await api.chatbot.test(text, latest.current);
      setMessages((m) => [...m, { id: nid(), role: 'assistant', text: a.text, createdAt: new Date().toISOString(), attachment: a.handedOver ? 'handover' : a.source }]);
    } finally {
      setTyping(false);
    }
  };

  return (
    <Card className="flex h-[560px] flex-col">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-foreground">{t('inboxPage.test.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('inboxPage.test.body')}</p>
        </div>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setMessages([])}>
            {t('inboxPage.test.clear')}
          </Button>
        )}
      </div>
      <ChatPanel
        className="min-h-0 flex-1"
        hideContext
        messages={messages}
        typing={typing}
        onSend={(text) => void send(text)}
        placeholder={t('inboxPage.test.placeholder')}
        suggestions={t('inboxPage.test.suggestions', { returnObjects: true }) as string[]}
        renderAttachment={(m) =>
          m.attachment === 'handover' ? (
            <Badge tone="warning" icon={<Hand className="size-3.5" aria-hidden />}>
              {t('inboxPage.test.handedOver')}
            </Badge>
          ) : m.attachment ? (
            <span className="text-xs text-muted-foreground">{t('inboxPage.test.source', { source: t(`inboxPage.test.sources.${m.attachment}`) })}</span>
          ) : null
        }
      />
    </Card>
  );
}

// ---------- Inbox (preview) ----------

const channelIcon: Record<InboxChannel, typeof Send> = { telegram: Send, instagram: Camera, facebook: Users, whatsapp: Phone };

export function ChannelIcon({ channel, className }: { channel: InboxChannel; className?: string }) {
  const Icon = channelIcon[channel];
  return <Icon className={cn('size-3.5', channel === 'telegram' && 'rtl-flip', className)} aria-hidden />;
}

function InboxPreview() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const inbox = useInbox();
  const list = inbox.data ?? [];
  const activeId = params.get('c') ?? undefined;
  const active = list.find((c) => c.id === activeId) ?? list[0];
  const opened = useRef<string | undefined>(undefined);

  // Opening a chat marks it read on the server (the dashboard count follows).
  useEffect(() => {
    if (!active || opened.current === active.id || !active.unread) return;
    opened.current = active.id;
    void api.inbox.open(active.id).then((c) => {
      queryClient.setQueryData<InboxConversation[]>(['inbox'], (old) => old?.map((x) => (x.id === c.id ? { ...c, messages: x.messages.length > c.messages.length ? x.messages : c.messages } : x)));
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    });
  }, [active, queryClient]);

  const select = (id: string) => setParams({ tab: 'inbox', c: id }, { replace: true });

  return (
    <div className="flex flex-col gap-6">
      <div role="note" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-info-soft p-4 text-on-info-soft">
        <MessageCircle className="size-5 shrink-0" aria-hidden />
        <p className="flex-1">
          <span className="font-semibold">{t('inboxPage.preview.label')}</span> {t('inboxPage.preview.body')}
        </p>
      </div>

      {inbox.isLoading ? (
        <SkeletonCard />
      ) : inbox.isError ? (
        <ErrorState onRetry={() => void inbox.refetch()} />
      ) : !list.length || !active ? (
        <EmptyState icon={<Inbox className="size-6" />} title={t('inboxPage.preview.emptyTitle')} description={t('inboxPage.preview.emptyBody')} />
      ) : (
        <div className="grid overflow-hidden rounded-lg border border-border bg-surface md:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_260px]">
          <ConversationList list={list} activeId={active.id} onSelect={select} />
          <ConversationView conv={active} />
          <CustomerDetails conv={active} />
        </div>
      )}

      <Roadmap />
    </div>
  );
}

function StatusBadge({ status }: { status: InboxConversation['status'] }) {
  const { t } = useTranslation();
  const tone = status === 'needsYou' ? 'warning' : status === 'bot' ? 'accent' : 'neutral';
  return <Badge tone={tone}>{t(`inboxPage.preview.status.${status}`)}</Badge>;
}

function ConversationList({ list, activeId, onSelect }: { list: InboxConversation[]; activeId: string; onSelect: (id: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const when = useWhen();
  return (
    <ul className="flex max-h-[520px] flex-col overflow-y-auto border-b border-border md:border-b-0 md:border-e" aria-label={t('inboxPage.preview.list')}>
      {list.map((c) => {
        const last = c.messages[c.messages.length - 1];
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onSelect(c.id)}
              aria-current={c.id === activeId ? 'true' : undefined}
              className={cn('transition-ui flex w-full flex-col gap-1 border-b border-border p-3 text-start', c.id === activeId ? 'bg-primary-soft' : 'hover:bg-surface-2')}
            >
              <span className="flex w-full items-center gap-2">
                <bdi className={cn('flex-1 truncate font-semibold', c.id === activeId ? 'text-on-primary-soft' : 'text-foreground')}>{c.customer}</bdi>
                {c.unread > 0 && (
                  <span className="tabular grid min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-on-primary" aria-label={t('inboxPage.preview.unread', { count: c.unread })}>
                    {formatNumber(c.unread, lang)}
                  </span>
                )}
              </span>
              <span dir="auto" className="w-full truncate text-sm text-muted-foreground">
                {last.text}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <ChannelIcon channel={c.channel} />
                {t(`platforms.${c.channel}`)} · {when(last.at)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ConversationView({ conv }: { conv: InboxConversation }) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const telegram = useTelegram();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'reply' | 'status' | null>(null);
  const canReply = !!telegram.data?.connected;

  const put = (c: InboxConversation) => {
    queryClient.setQueryData<InboxConversation[]>(['inbox'], (old) => old?.map((x) => (x.id === c.id ? c : x)));
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy('reply');
    try {
      put(await api.inbox.reply(conv.id, body));
      setText('');
      toast({ tone: 'success', title: t('inboxPage.preview.replySent') });
    } finally {
      setBusy(null);
    }
  };

  const setStatus = async (status: InboxConversation['status']) => {
    setBusy('status');
    try {
      put(await api.inbox.setStatus(conv.id, status));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="flex min-h-[420px] min-w-0 flex-col" aria-label={t('inboxPage.preview.conversation', { name: conv.customer })}>
      <header className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <bdi className="flex-1 font-semibold text-foreground">{conv.customer}</bdi>
        <StatusBadge status={conv.status} />
        {conv.status === 'needsYou' ? (
          <Button variant="secondary" size="sm" loading={busy === 'status'} disabled={!!busy} onClick={() => void setStatus('done')}>
            <CheckCircle2 className="size-4" aria-hidden />
            {t('inboxPage.preview.markDone')}
          </Button>
        ) : (
          <Button variant="ghost" size="sm" loading={busy === 'status'} disabled={!!busy} onClick={() => void setStatus('needsYou')}>
            <Hand className="size-4" aria-hidden />
            {t('inboxPage.preview.markNeedsYou')}
          </Button>
        )}
      </header>
      <ol className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        {conv.messages.map((m) => (
          <li key={m.id} className={cn('flex max-w-[85%] flex-col gap-1', m.from === 'customer' ? 'self-start' : 'self-end items-end')}>
            <span
              dir="auto"
              className={cn(
                'rounded-xl px-3 py-2',
                m.from === 'customer' ? 'rounded-es-sm bg-surface-2 text-foreground' : m.from === 'bot' ? 'rounded-ee-sm bg-accent-soft text-accent-text' : 'rounded-ee-sm bg-primary text-on-primary',
              )}
            >
              {m.text}
            </span>
            <span className="text-xs text-muted-foreground">
              {m.from !== 'customer' && `${t(`inboxPage.preview.from.${m.from}`)} · `}
              {formatTime(m.at, lang)}
            </span>
          </li>
        ))}
      </ol>
      <form className="flex items-center gap-2 border-t border-border p-3" onSubmit={(e) => void send(e)}>
        <Input
          dir="auto"
          value={text}
          maxLength={2000}
          disabled={!canReply}
          onChange={(e) => setText(e.target.value)}
          placeholder={canReply ? t('inboxPage.preview.replyPlaceholder') : t('inboxPage.preview.replyNeedsTelegram')}
          aria-label={canReply ? t('inboxPage.preview.replyPlaceholder') : t('inboxPage.preview.replyNeedsTelegram')}
        />
        <Button type="submit" size="icon" loading={busy === 'reply'} disabled={!canReply || !text.trim() || !!busy} aria-label={t('a11y.sendMessage')}>
          <Send className="rtl-flip size-4" aria-hidden />
        </Button>
      </form>
    </section>
  );
}

function CustomerDetails({ conv }: { conv: InboxConversation }) {
  const { t } = useTranslation();
  const lang = useLang();
  return (
    <aside className="hidden flex-col gap-4 border-s border-border p-4 xl:flex" aria-label={t('inboxPage.preview.customer')}>
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-primary-soft text-xl font-bold text-on-primary-soft" aria-hidden>
          {conv.customer.trim()[0]}
        </span>
        <bdi className="font-semibold text-foreground">{conv.customer}</bdi>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <ChannelIcon channel={conv.channel} />
          {t(`platforms.${conv.channel}`)}
        </span>
      </div>
      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{t('inboxPage.preview.messages')}</dt>
          <dd className="tabular font-medium text-foreground">{formatNumber(conv.messageCount, lang)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{t('inboxPage.preview.firstSeen')}</dt>
          <dd className="text-foreground">{formatDate(conv.firstSeen, lang)}</dd>
        </div>
      </dl>
      <div>
        <p className="mb-2 text-sm text-muted-foreground">{t('inboxPage.preview.tags')}</p>
        <div className="flex flex-wrap gap-1.5">
          {conv.tags.map((tag) => (
            <Badge key={tag}>
              <bdi>{tag}</bdi>
            </Badge>
          ))}
        </div>
      </div>
    </aside>
  );
}

function Roadmap() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const notify = useNotifyList();
  const channels: InboxChannel[] = ['instagram', 'facebook', 'whatsapp'];

  const ask = async (c: InboxChannel) => {
    await api.inbox.notifyMe(c);
    void queryClient.invalidateQueries({ queryKey: ['notify-me'] });
    toast({ tone: 'success', title: t('inboxPage.roadmap.notified', { channel: t(`platforms.${c}`) }) });
  };

  return (
    <section aria-labelledby="roadmap-title">
      <h2 id="roadmap-title" className="mb-1 text-lg font-semibold text-foreground">
        {t('inboxPage.roadmap.title')}
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">{t('inboxPage.roadmap.body')}</p>
      <div className="grid gap-4 md:grid-cols-3">
        {channels.map((c) => {
          const asked = notify.data?.includes(c);
          return (
            <Card key={c} className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-surface-2 text-muted-foreground" aria-hidden>
                  <ChannelIcon channel={c} className="size-5" />
                </span>
                <p className="flex-1 font-semibold text-foreground">{t(`platforms.${c}`)}</p>
                <Badge>{t('inboxPage.roadmap.soon')}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">{t(`inboxPage.roadmap.${c}`)}</p>
              <Button variant="secondary" size="sm" className="self-start" disabled={asked} onClick={() => void ask(c)}>
                {asked ? <CheckCircle2 className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
                {asked ? t('inboxPage.roadmap.asked') : t('inboxPage.roadmap.notify')}
              </Button>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
