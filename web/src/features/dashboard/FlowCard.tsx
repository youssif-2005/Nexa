import { useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { useAutopilot, useChatbot, useFacebook, useTelegramConnected } from '@/api/hooks';
import type { Overview } from '@/api/types';
import { useLang } from '@/features/compose/parts';
import { Panel, StatusPill } from './Panel';

type Tone = 'plain' | 'ai' | 'wait' | 'result';
interface FlowNode {
  key: string;
  title: string;
  sub: string;
  to: string;
  tone?: Tone;
}
/** Three steps, two ways out, one result: the shape of both automations. */
type Flow = [FlowNode, FlowNode, FlowNode, FlowNode, FlowNode, FlowNode];

const tones: Record<Tone, string> = {
  plain: 'border-border bg-surface-2',
  ai: 'border-secondary bg-primary-soft shadow-glow-violet',
  wait: 'border-warning bg-warning-soft',
  result: 'border-accent bg-accent-soft shadow-glow-cyan',
};

function Node({ node }: { node: FlowNode }) {
  return (
    <Link to={node.to} className={cn('transition-ui block w-full min-w-0 rounded-md border px-3 py-2.5 hover:border-border-strong', tones[node.tone ?? 'plain'])}>
      <span className="block font-semibold leading-snug text-foreground">{node.title}</span>
      <span className="block text-sm leading-snug text-muted-foreground">{node.sub}</span>
    </Link>
  );
}

function Dot({ className }: { className: string }) {
  return <span className={cn('absolute size-2 -translate-y-1/2 rounded-full bg-current ring-4 ring-current/20', className)} />;
}

function Line({ className }: { className?: string }) {
  return (
    <span className={cn('relative block h-0.5 w-full self-center bg-current text-secondary', className)} aria-hidden>
      <Dot className="-start-1 top-1/2" />
      <Dot className="-end-1 top-1/2" />
    </span>
  );
}

/** One line that splits in two, or (joined) two that meet. Mirrored in Arabic. */
function Fork({ join, className }: { join?: boolean; className: string }) {
  return (
    <span className={cn('relative block w-full self-stretch', className)} aria-hidden>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="rtl-flip absolute inset-0 size-full" fill="none" stroke="currentColor" strokeWidth="2">
        <path vectorEffect="non-scaling-stroke" d={join ? 'M0 25C50 25 50 50 100 50' : 'M0 50C50 50 50 25 100 25'} />
        <path vectorEffect="non-scaling-stroke" d={join ? 'M0 75C50 75 50 50 100 50' : 'M0 50C50 50 50 75 100 75'} />
      </svg>
      <Dot className={join ? '-start-1 top-1/4' : '-end-1 top-1/4'} />
      <Dot className={join ? '-start-1 top-3/4' : '-end-1 top-3/4'} />
      <Dot className={join ? '-end-1 top-1/2' : '-start-1 top-1/2'} />
    </span>
  );
}

function FlowMap({ flow, label }: { flow: Flow; label: string }) {
  const [a, b, c, up, down, end] = flow;
  return (
    <>
      <div role="group" aria-label={label} className="hidden items-center py-1 @2xl:grid @2xl:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1.1fr)_1.25rem_minmax(0,1.1fr)_2.25rem_minmax(0,1.1fr)_2.25rem_minmax(0,1.1fr)] @4xl:grid-cols-[minmax(0,1fr)_2rem_minmax(0,1.1fr)_2rem_minmax(0,1fr)_3.5rem_minmax(0,1fr)_3.5rem_minmax(0,1fr)]">
        <Node node={a} />
        <Line />
        <Node node={b} />
        <Line />
        <Node node={c} />
        <Fork className="text-secondary" />
        <div className="grid grid-rows-2">
          <div className="flex items-center py-1.5"><Node node={up} /></div>
          <div className="flex items-center py-1.5"><Node node={down} /></div>
        </div>
        <Fork join className="text-accent" />
        <Node node={end} />
      </div>
      {/* Phones: the same road, top to bottom. */}
      <div role="group" aria-label={label} className="flex flex-col items-stretch gap-1.5 @2xl:hidden">
        {[a, b, c].map((n) => (
          <div key={n.key} className="flex flex-col items-center gap-1.5">
            <Node node={n} />
            <ArrowDown className="size-4 text-secondary" aria-hidden />
          </div>
        ))}
        <div className="grid grid-cols-2 gap-2">
          <Node node={up} />
          <Node node={down} />
        </div>
        <ArrowDown className="size-4 self-center text-accent-text" aria-hidden />
        <Node node={end} />
      </div>
    </>
  );
}

/** What MINTA does on its own, and where it stops for the owner. Every step opens its page. */
export function FlowCard({ data, className }: { data: Overview; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [tab, setTab] = useState<'posts' | 'replies'>('posts');
  const autopilot = useAutopilot();
  const bot = useChatbot();
  const telegram = useTelegramConnected();
  const facebook = useFacebook();
  const n = (v: number) => formatNumber(v, lang);
  const text = (key: string, count?: number) => t(`dashboard.flow.${key}`, count === undefined ? {} : { count, n: n(count) });
  const channel = (on: boolean | undefined) => text(on ? 'on' : 'off');

  const flows: Record<typeof tab, Flow> = {
    posts: [
      { key: 'idea', title: text('idea'), sub: text('ideaSub'), to: '/app/create' },
      { key: 'write', title: text('write'), sub: text('writeSub'), to: '/app/scheduler?tab=autopilot', tone: 'ai' },
      { key: 'approve', title: text('approve'), sub: text('approveSub', data.posts.pending), to: '/app/scheduler', tone: data.posts.pending ? 'wait' : 'plain' },
      { key: 'telegram', title: t('platforms.telegram'), sub: channel(telegram.data === true), to: '/app/integrations' },
      { key: 'facebook', title: t('platforms.facebook'), sub: channel(facebook.data?.ready), to: '/app/integrations' },
      { key: 'published', title: text('published'), sub: text('publishedSub', data.totals.published), to: '/app/scheduler', tone: 'result' },
    ],
    replies: [
      { key: 'message', title: text('message'), sub: text('messageSub', data.totals.messages), to: '/app/inbox' },
      { key: 'read', title: text('read'), sub: text('readSub'), to: '/app/inbox' },
      { key: 'reply', title: text('reply'), sub: text('replySub'), to: '/app/inbox', tone: 'ai' },
      { key: 'send', title: text('send'), sub: text('sendSub', data.totals.replies), to: '/app/inbox' },
      { key: 'you', title: text('you'), sub: text('youSub', data.needsYou), to: '/app/inbox', tone: data.needsYou ? 'wait' : 'plain' },
      { key: 'done', title: text('done'), sub: text('doneSub'), to: '/app/inbox', tone: 'result' },
    ],
  };

  const auto = autopilot.data;
  const status =
    tab === 'posts'
      ? auto && { on: auto.configured && !auto.paused && auto.mode !== 'manual', label: auto.configured ? text(auto.paused ? 'paused' : `mode.${auto.mode}`) : t('dashboard.autoOff') }
      : bot.data && { on: bot.data.enabled && telegram.data === true, label: text(bot.data.enabled && telegram.data === true ? 'botOn' : 'botOff') };

  return (
    <Panel
      id="flow"
      title={text('title')}
      description={text(`${tab}Hint`)}
      className={className}
      badge={status && <StatusPill on={status.on}>{status.label}</StatusPill>}
      action={
        <div role="group" aria-label={text('title')} className="flex rounded-md border border-border p-1">
          {(['posts', 'replies'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={cn('transition-ui min-h-9 rounded-sm px-3 text-sm font-semibold pointer-coarse:min-h-11', tab === k ? 'bg-ai text-on-ai' : 'text-muted-foreground hover:text-foreground')}>
              {text(`tabs.${k}`)}
            </button>
          ))}
        </div>
      }
    >
      <FlowMap key={tab} flow={flows[tab]} label={text('title')} />
    </Panel>
  );
}
