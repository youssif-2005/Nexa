import { useMemo } from 'react';
import { AlertTriangle, CalendarHeart, CalendarPlus, CheckCheck, Coffee, Package, PenSquare, PlugZap, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format';
import { useAutopilot, useBusiness, useDashboard, useMe, useOccasions, usePosts, useProducts } from '@/api/hooks';
import type { Occasion, ScheduledPost } from '@/api/types';
import { useChannels, useLang } from '@/features/compose/parts';

const DAY = 86_400_000;
export const startOfDay = (d: Date | number = Date.now()) => new Date(new Date(d).setHours(0, 0, 0, 0));
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** Egypt's week starts on Saturday. */
export const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 1) % 7));
export const occasionDay = (o: Occasion) => new Date(`${o.date}T00:00:00`);

export interface NextStep {
  key: 'fix' | 'approve' | 'product' | 'first' | 'connect' | 'occasion' | 'empty' | 'fine';
  icon: LucideIcon;
  to: string;
  title: string;
  body: string;
  action: string;
}

/** What is going on today and the ONE thing to do next. Every home screen is built on this. */
export function useToday() {
  const { t } = useTranslation();
  const lang = useLang();
  const posts = usePosts();
  const products = useProducts();
  const occasions = useOccasions();
  const business = useBusiness();
  const autopilot = useAutopilot();
  const summary = useDashboard();
  const me = useMe();
  const channels = useChannels();
  const loading = posts.isLoading || products.isLoading || channels.loading;

  const all = useMemo(() => [...(posts.data ?? [])].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)), [posts.data]);
  const by = (...s: ScheduledPost['status'][]) => all.filter((p) => s.includes(p.status));
  const pending = by('pending');
  const upcoming = by('scheduled');
  const drafts = by('draft');
  const published = by('published').reverse();
  const trouble = by('failed', 'missed').filter((p) => Date.now() - new Date(p.scheduledAt).getTime() < 14 * DAY);

  const near = useMemo(() => {
    const today = startOfDay();
    const type = business.data?.type;
    return (occasions.data ?? [])
      .filter((o) => occasionDay(o) >= today && (o.businessTypes === 'all' || (type && o.businessTypes.includes(type))))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [occasions.data, business.data]);
  const nextOccasion = near[0];
  const occasionIn = nextOccasion ? Math.round((occasionDay(nextOccasion).getTime() - startOfDay().getTime()) / DAY) : undefined;

  const step = (key: NextStep['key'], icon: LucideIcon, to: string, p: Record<string, string | number> = {}): NextStep => ({
    key,
    icon,
    to,
    title: t(`main.next.${key}.title`, p),
    body: t(`main.next.${key}.body`, p),
    action: t(`main.next.${key}.action`, p),
  });
  const steps: NextStep[] = [];
  if (trouble.length) steps.push(step('fix', AlertTriangle, '/app/scheduler', { count: trouble.length, n: formatNumber(trouble.length, lang) }));
  if (pending.length) steps.push(step('approve', CheckCheck, '/app/scheduler', { count: pending.length, n: formatNumber(pending.length, lang) }));
  if (!products.data?.length) steps.push(step('product', Package, '/app/products'));
  if (!all.length) steps.push(step('first', PenSquare, '/app/create'));
  if (!channels.ready.length) steps.push(step('connect', PlugZap, '/app/integrations'));
  if (nextOccasion && occasionIn !== undefined && occasionIn <= 14)
    steps.push(step('occasion', CalendarHeart, `/app/occasions/${nextOccasion.id}`, { name: t(nextOccasion.nameKey), count: occasionIn, n: formatNumber(occasionIn, lang) }));
  const weekAhead = upcoming.filter((p) => new Date(p.scheduledAt).getTime() < Date.now() + 7 * DAY);
  if (all.length && !weekAhead.length) steps.push(step('empty', CalendarPlus, '/app/create'));
  if (!steps.length) steps.push(step('fine', Coffee, '/app/create', { count: weekAhead.length, n: formatNumber(weekAhead.length, lang) }));

  /** The short setup list. It disappears when everything is done. */
  const setup = [
    { key: 'brand', done: true, to: '/app/brand' },
    { key: 'product', done: !!products.data?.length, to: '/app/products' },
    { key: 'post', done: all.length > 0, to: '/app/create' },
    { key: 'connect', done: channels.ready.length > 0, to: '/app/integrations' },
    { key: 'autopilot', done: !!autopilot.data?.configured, to: '/app/scheduler?tab=autopilot' },
    { key: 'data', done: !!summary.data?.setup.dataFile, to: '/app/analyst' },
  ];

  const hour = new Date().getHours();
  const greeting = t(`main.hello.${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}`, { name: `\u2068${me.data?.name.split(' ')[0] ?? ''}\u2069` });
  return { loading, all, pending, upcoming, drafts, published, trouble, near, nextOccasion, occasionIn, steps, next: steps[0], nextOther: steps.find((s) => s.key !== 'fix' && s.key !== 'approve'), setup, greeting, products: products.data ?? [], messages: summary.data?.stats.newMessages ?? 0 };
}
export type Today = ReturnType<typeof useToday>;
