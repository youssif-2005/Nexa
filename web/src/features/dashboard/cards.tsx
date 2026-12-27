import { useId, useState, type FormEvent } from 'react';
import { FileUp, MessageCircle, SendHorizontal, Swords } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber, formatPercent } from '@/lib/format';
import { useChatbot, useCompetitorAnalysis, useCompetitors, useDashboard, useTelegramConnected } from '@/api/hooks';
import type { InboxChannel, Overview } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { ChannelIcon } from '@/components/ui/ChannelIcon';
import { AreaTrendChart, ChartLegend, DataTable, DonutChart, type Series } from '@/components/charts/Charts';
import { useAssistantStore } from '@/features/assistant/useAssistantChat';
import { useChannels, useLang } from '@/features/compose/parts';
import { useNewPost } from '@/features/compose/useNewPost';
import { useUiStore } from '@/stores/ui';
import { Panel, inner } from './Panel';
import type { Today } from './today';

function useN() {
  const lang = useLang();
  return (v: number) => formatNumber(v, lang);
}

/** What the latest sales file says, what to do about it, and a box to ask anything else. */
export function AskCard({ today, className }: { today: Today; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const summary = useDashboard();
  const newPost = useNewPost();
  const id = useId();
  const [text, setText] = useState('');
  const insight = summary.data?.insight;
  const top = insight && [...insight.records].sort((a, b) => b.revenue - a.revenue)[0];
  const total = insight ? (insight.revenueTotal ?? insight.records.reduce((s, r) => s + r.revenue, 0)) : 0;
  const product = top && today.products.find((p) => p.name.trim() === top.product.trim());

  const ask = (question: string) => {
    const q = question.trim();
    if (!q) return;
    useAssistantStore.getState().setAsk(q);
    useUiStore.getState().setAssistantOpen(true);
    setText('');
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(text);
  };

  return (
    <Panel id="ask" title={t('dashboard.ask.title')} description={t('dashboard.ask.hint')} className={className}>
      <div className="flex flex-1 flex-col gap-3">
        {insight && top ? (
          <>
            <div className={inner}>
              <p className="text-sm text-muted-foreground">
                <Trans i18nKey="dashboard.ask.from" values={{ file: insight.fileName }} components={{ file: <bdi /> }} />
              </p>
              <p className="mt-1 text-foreground">
                <Trans i18nKey="dashboard.ask.best" values={{ product: top.product, share: formatPercent(total ? top.revenue / total : 0, lang) }} components={{ b: <strong className="font-semibold" /> }} />
              </p>
            </div>
            <div className={inner}>
              <p className="text-sm text-muted-foreground">{t('dashboard.ask.suggested')}</p>
              <p className="mt-1 text-foreground">{t('dashboard.ask.postIt', { product: `\u2068${top.product}\u2069` })}</p>
              <Button variant="ai" size="sm" className="mt-3" onClick={() => newPost({ topic: top.product, productId: product?.id })}>
                {t('dashboard.ask.postItAction')}
              </Button>
            </div>
          </>
        ) : (
          <div className={inner}>
            <p className="font-semibold text-foreground">{t('dashboard.ask.noData')}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t('dashboard.ask.noDataBody')}</p>
            <Button asChild variant="secondary" size="sm" className="mt-3">
              <Link to="/app/analyst">
                <FileUp className="size-4" aria-hidden />
                {t('dashboard.ask.upload')}
              </Link>
            </Button>
          </div>
        )}

        <div className={cn(inner, 'mt-auto p-3')}>
          <form onSubmit={submit} className="flex items-center gap-2">
            <label htmlFor={id} className="sr-only">
              {t('dashboard.ask.placeholder')}
            </label>
            <input
              id={id}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('dashboard.ask.placeholder')}
              dir={text ? 'auto' : undefined}
              autoComplete="off"
              className="h-11 min-w-0 flex-1 rounded-md bg-transparent px-2 text-foreground placeholder:text-muted-foreground"
            />
            <Button type="submit" variant="ai" size="icon" aria-label={t('a11y.sendMessage')} disabled={!text.trim()}>
              <SendHorizontal className="rtl-flip size-4" aria-hidden />
            </Button>
          </form>
          <ul className="mt-2 flex flex-wrap gap-2">
            {(t('dashboard.ask.chips', { returnObjects: true }) as string[]).map((q) => (
              <li key={q}>
                <button type="button" onClick={() => ask(q)} className="transition-ui min-h-9 rounded-full border border-border-strong px-3 text-sm text-foreground hover:border-primary hover:text-primary-text pointer-coarse:min-h-11">
                  {q}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

/** Customer messages, and the ones handed to the owner (orders, special requests), day by day. */
export function WeekCard({ data, className }: { data: Overview; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const n = useN();
  const telegram = useTelegramConnected();
  const bot = useChatbot();
  const series: Series[] = [
    { key: 'messages', name: t('dashboard.week.messages'), color: 'var(--chart-2)' },
    { key: 'handed', name: t('dashboard.week.handed'), color: 'var(--chart-1)' },
  ];
  const day = (iso: string, weekday: 'short' | 'long') => formatDate(`${iso}T00:00:00`, lang, { weekday });
  const empty = !data.totals.messages;
  const connected = telegram.data === true;

  return (
    <Panel id="week" title={t('dashboard.week.title')} description={t('dashboard.week.hint')} className={className} action={!empty && <ChartLegend series={series} className="pt-1" />}>
      {empty ? (
        <div className="grid flex-1 place-content-center justify-items-center gap-2 py-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent-text" aria-hidden>
            <MessageCircle className="size-6" />
          </span>
          <p className="font-semibold text-foreground">{t('dashboard.week.empty')}</p>
          <p className="max-w-sm text-sm text-muted-foreground">{t(connected && bot.data?.enabled ? 'dashboard.week.emptyReady' : 'dashboard.week.emptyBody')}</p>
          {!(connected && bot.data?.enabled) && (
            <Button asChild variant="secondary" size="sm" className="mt-2">
              <Link to={connected ? '/app/inbox' : '/app/integrations'}>{t(connected ? 'dashboard.week.turnOn' : 'dashboard.week.connect')}</Link>
            </Button>
          )}
        </div>
      ) : (
        <figure aria-label={t('dashboard.week.title')}>
          <AreaTrendChart data={data.week.map((d) => ({ label: day(d.date, 'short'), messages: d.messages, handed: d.handed }))} series={series} height={232} />
          <div className="sr-only">
            <DataTable caption={t('dashboard.week.title')} columns={[t('dashboard.week.day'), ...series.map((s) => s.name)]} rows={data.week.map((d) => [day(d.date, 'long'), n(d.messages), n(d.handed)])} />
          </div>
        </figure>
      )}
    </Panel>
  );
}

const channelList: { key: InboxChannel; color: string }[] = [
  { key: 'telegram', color: 'bg-chart-2' },
  { key: 'facebook', color: 'bg-chart-4' },
  { key: 'instagram', color: 'bg-chart-1' },
  { key: 'whatsapp', color: 'bg-chart-5' },
];

/** Where the posts went. Channels that cannot publish yet say so instead of showing a zero. */
export function ChannelsCard({ data, className }: { data: Overview; className?: string }) {
  const { t } = useTranslation();
  const n = useN();
  const { ready } = useChannels();
  const count = (k: InboxChannel) => (k === 'telegram' || k === 'facebook' ? (data.channels[k] ?? 0) : 0);
  const max = Math.max(1, ...channelList.map((c) => count(c.key)));
  return (
    <Panel id="channels" title={t('dashboard.channels.title')} description={t('dashboard.channels.hint', { n: n(data.funnel.days) })} className={className}>
      <ul className="flex flex-1 flex-col justify-around gap-3">
        {channelList.map((c) => {
          const live = c.key === 'telegram' || c.key === 'facebook';
          const on = live && ready.includes(c.key as 'telegram' | 'facebook');
          const v = count(c.key);
          return (
            <li key={c.key} className="flex min-h-6 items-center gap-3">
              <ChannelIcon channel={c.key} className={live ? 'text-foreground' : 'text-muted-foreground'} />
              <span className="sr-only">{t(`platforms.${c.key}`)}</span>
              {live && (on || v > 0) ? (
                <>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                    <span className={cn('block h-full rounded-full', c.color)} style={{ inlineSize: `${(v / max) * 100}%` }} />
                  </span>
                  <span className="metric min-w-8 text-end text-foreground">{n(v)}</span>
                </>
              ) : (
                <>
                  <span className="flex-1 text-sm text-muted-foreground" aria-hidden>
                    {t(`platforms.${c.key}`)}
                  </span>
                  {live ? (
                    <Link to="/app/integrations" className="text-sm font-semibold text-primary-text hover:underline">
                      {t('dashboard.channels.connect')}
                    </Link>
                  ) : (
                    <span className="text-sm text-muted-foreground">{t('dashboard.channels.soon')}</span>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** From prepared to published: where posts stop on the way. */
export function FunnelCard({ data, className }: { data: Overview; className?: string }) {
  const { t } = useTranslation();
  const n = useN();
  const { prepared, approved, published, days } = data.funnel;
  const steps = [
    { key: 'prepared', v: prepared },
    { key: 'approved', v: approved },
    { key: 'published', v: published },
  ];
  return (
    <Panel id="funnel" title={t('dashboard.funnel.title')} description={t('dashboard.funnel.hint', { n: n(days) })} className={className}>
      {prepared === 0 ? (
        <p className="grid flex-1 place-content-center py-6 text-center text-sm text-muted-foreground">{t('dashboard.funnel.empty')}</p>
      ) : (
        <ul className="grid min-h-36 flex-1 grid-cols-3 gap-3">
          {steps.map((s) => (
            <li key={s.key} className="flex flex-col items-center gap-1.5 text-center">
              <span className="flex w-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className="metric text-lg text-foreground">{n(s.v)}</span>
                <span className="bg-bar block min-h-1 w-full max-w-16 rounded-t-sm" style={{ blockSize: `${(s.v / prepared) * 70}%` }} aria-hidden />
              </span>
              <span className="min-h-10 text-sm leading-tight text-muted-foreground">{t(`dashboard.funnel.${s.key}`)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Tile({ label, value, hint, good }: { label: string; value: string; hint: string; good?: boolean }) {
  return (
    <div className={cn(inner, 'flex flex-col gap-1')}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>
        <span className="metric block text-2xl text-foreground">{value}</span>
        <span className={cn('mt-1 block text-sm', good ? 'text-success' : 'text-muted-foreground')}>{hint}</span>
      </dd>
    </div>
  );
}

/** The side column: the week in four numbers, the posts as they are now, and you next to your competitors. */
export function WeekPanel({ data, className }: { data: Overview; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const n = useN();
  const { totals: s, posts } = data;
  const versus = (now: number, before: number) => (now === before ? t('dashboard.stats.same') : t('dashboard.stats.versus', { n: `\u2066${now > before ? '+' : '-'}${n(Math.abs(now - before))}\u2069` }));

  const states = [
    { key: 'published', value: posts.published, color: 'var(--chart-2)' },
    { key: 'scheduled', value: posts.scheduled, color: 'var(--chart-4)' },
    { key: 'pending', value: posts.pending, color: 'var(--chart-3)' },
    { key: 'draft', value: posts.draft, color: 'var(--color-border-strong)' },
    { key: 'stuck', value: posts.stuck, color: 'var(--color-danger)' },
  ].filter((x) => x.value > 0 || (x.key !== 'stuck' && x.key !== 'draft'));
  const all = states.reduce((sum, x) => sum + x.value, 0);

  return (
    <Panel id="stats" title={t('dashboard.stats.title')} description={t('dashboard.stats.hint')} className={className}>
      <div className="flex flex-1 flex-col gap-3 @2xl:grid @2xl:grid-cols-2 @2xl:items-start">
        <dl className="grid grid-cols-2 gap-3 @2xl:col-span-2 @2xl:grid-cols-4">
          <Tile label={t('dashboard.stats.messages')} value={n(s.messages)} hint={versus(s.messages, s.messagesBefore)} good={s.messages > s.messagesBefore} />
          <Tile label={t('dashboard.stats.ai')} value={s.replies ? formatPercent(s.aiReplies / s.replies, lang) : n(0)} hint={t('dashboard.stats.replies', { count: s.replies, n: n(s.replies) })} good={s.aiReplies > 0} />
          <Tile label={t('dashboard.stats.published')} value={n(s.published)} hint={versus(s.published, s.publishedBefore)} good={s.published > s.publishedBefore} />
          <Tile label={t('dashboard.stats.images')} value={n(s.images)} hint={t(s.images ? 'dashboard.stats.imagesReady' : 'dashboard.stats.imagesNone')} good={s.images > 0} />
        </dl>

        <section aria-labelledby="states-title" className={inner}>
          <h3 id="states-title" className="mb-3 font-semibold text-foreground">
            {t('dashboard.states.title')}
          </h3>
          {all === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">{t('dashboard.states.empty')}</p>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
              <DonutChart size={124} data={states.map((x) => ({ label: t(`dashboard.states.${x.key}`), value: x.value, color: x.color }))}>
                <span className="metric text-xl text-foreground">{n(all)}</span>
                <span className="text-xs text-muted-foreground">{t('dashboard.states.unit')}</span>
              </DonutChart>
              <ul className="flex min-w-32 flex-1 flex-col gap-1.5 text-sm">
                {states.map((x) => (
                  <li key={x.key} className="flex items-center gap-2 text-foreground">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: x.color }} aria-hidden />
                    <span className="flex-1">{t(`dashboard.states.${x.key}`)}</span>
                    <span className="metric">{n(x.value)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <RivalsCard published={s.published} />
      </div>
    </Panel>
  );
}

/** You next to your competitors: the price when the analysis knows it, else how often each one posts. */
function RivalsCard({ published }: { published: number }) {
  const { t } = useTranslation();
  const n = useN();
  const analysis = useCompetitorAnalysis();
  const competitors = useCompetitors();
  const rivals = competitors.data ?? [];
  const mine = analysis.data?.you.priceLevel;
  const byPrice = !!mine && rivals.some((c) => c.profile.priceLevel);
  const rows = [
    { id: 'you', name: t('dashboard.rivals.you'), value: byPrice ? mine : published, mine: true },
    ...rivals.slice(0, 4).map((c) => ({ id: c.id, name: c.name, value: byPrice ? c.profile.priceLevel : c.profile.postsPerWeek, mine: false })),
  ];
  const max = byPrice ? 3 : Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <section aria-labelledby="rivals-title" className={cn(inner, rivals.length > 0 && 'flex-1 @2xl:h-full')}>
      <h3 id="rivals-title" className="mb-3 font-semibold text-foreground">
        {t(rivals.length && !byPrice ? 'dashboard.rivals.posts' : 'dashboard.rivals.price')}
      </h3>
      {rivals.length === 0 ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">{t('dashboard.rivals.empty')}</p>
          <Button asChild variant="secondary" size="sm">
            <Link to="/app/competitors">
              <Swords className="size-4" aria-hidden />
              {t('dashboard.rivals.add')}
            </Link>
          </Button>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {rows.map((r) => (
            <li key={r.id} className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
              <bdi className={cn('truncate text-foreground', r.mine && 'font-semibold')}>{r.name}</bdi>
              <span className="h-2 overflow-hidden rounded-full bg-border" aria-hidden>
                <span className={cn('block h-full rounded-full', r.mine ? 'bg-chart-2' : 'bg-border-strong')} style={{ inlineSize: `${((r.value ?? 0) / max) * 100}%` }} />
              </span>
              <span className={cn('min-w-10 text-end', r.value == null || byPrice ? 'text-muted-foreground' : 'metric text-foreground')}>
                {r.value == null ? t('dashboard.rivals.unknown') : byPrice ? t(`dashboard.rivals.level.${r.value}`) : n(r.value)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
