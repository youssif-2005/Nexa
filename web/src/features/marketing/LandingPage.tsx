import { useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Zap,
  BarChart3,
  Bot,
  CalendarClock,
  CalendarHeart,
  Check,
  Coffee,
  Gift,
  Hand,
  Image,
  Layers,
  Palette,
  PenSquare,
  Pill,
  Rocket,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Swords,
  Timer,
  Briefcase,
  UserPlus,
  Wand2,
  Eye,
  ShoppingCart,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { Card, StatCard } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/EmptyState';
import { usePlans } from '@/api/hooks';
import { FinalCta, PlanCard, Section, SectionHeading } from './parts';
import { useReveal } from './useReveal';

const m = (key: string) => `marketing.${key}`;

/** Static, decorative dashboard preview built from real app components. Hidden from assistive tech. */
function HeroPreview() {
  const { t } = useTranslation();
  return (
    <div aria-hidden inert className="pointer-events-none select-none">
      <div className="overflow-hidden rounded-2xl border border-border bg-background shadow-glow-violet">
        <div className="flex items-center gap-2 border-b border-border bg-surface px-4 py-3">
          <span className="size-3 rounded-full bg-border-strong" />
          <span className="size-3 rounded-full bg-border-strong" />
          <span className="size-3 rounded-full bg-border-strong" />
          <span className="ms-3 h-5 w-40 rounded-md bg-surface-2" />
        </div>
        <div className="flex">
          <div className="hidden w-14 shrink-0 flex-col items-center gap-3 border-e border-border bg-surface py-4 sm:flex">
            {[BarChart3, PenSquare, Image, CalendarClock, CalendarHeart].map((Icon, i) => (
              <span key={i} className={cn('grid size-9 place-items-center rounded-md', i === 0 ? 'bg-primary-soft text-on-primary-soft' : 'text-muted-foreground')}>
                <Icon className="size-5" />
              </span>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-5">
            <p className="font-heading text-lg font-bold text-foreground">{t(m('hero.previewGreeting'))}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatCard label={t(m('hero.previewSales'))} value={18450} delta={0.12} icon={<Wallet className="size-4" />} />
              <StatCard label={t(m('hero.previewOrders'))} value={326} delta={0.08} icon={<ShoppingCart className="size-4" />} />
              <div className="hidden sm:block">
                <StatCard label={t(m('hero.previewReach'))} value={4210} delta={0.21} icon={<Eye className="size-4" />} />
              </div>
            </div>
            <div className="grid gap-3 xl:grid-cols-[3fr_2fr]">
              <Card className="flex flex-col gap-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{t(m('hero.previewApproval'))}</span>
                  <StatusBadge status="pending" />
                </div>
                <p className="text-sm text-muted-foreground">{t(m('hero.previewCaption'))}</p>
                <div className="flex gap-2">
                  <span className="inline-flex h-8 items-center rounded-md bg-cta px-3 text-sm font-semibold text-on-cta">{t('common.approve')}</span>
                  <span className="inline-flex h-8 items-center rounded-md border border-border-strong px-3 text-sm font-semibold text-foreground">{t('common.edit')}</span>
                </div>
              </Card>
              <Card className="flex flex-col justify-between gap-3 bg-accent-soft p-4">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-accent-text">
                  <CalendarHeart className="size-4" />
                  {t(m('hero.previewOccasion'))}
                </span>
                <span className="inline-flex h-8 w-fit items-center gap-1 rounded-md bg-ai px-3 text-sm font-semibold text-on-ai">
                  <Sparkles className="size-4" />
                  {t(m('hero.previewOccasionCta'))}
                </span>
              </Card>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Hero() {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="hero-title" className="bg-aurora overflow-hidden border-b border-border">
      <div className="mx-auto grid max-w-[var(--content-site)] items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-[5fr_6fr]">
        <div className="flex flex-col items-start gap-6">
          <Badge tone="accent" icon={<Sparkles className="size-3.5" aria-hidden />}>
            {t(m('hero.eyebrow'))}
          </Badge>
          <h1 id="hero-title" className="font-heading text-3xl font-bold leading-tight text-foreground md:text-5xl">
            {t(m('hero.title'))}
          </h1>
          <p className="text-lg leading-relaxed text-muted-foreground">{t(m('hero.body'))}</p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to="/signup">{t(m('hero.primary'))}</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <a href="#how">{t(m('hero.secondary'))}</a>
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{t(m('hero.note'))}</p>
        </div>
        <div>
          <p className="sr-only">{t(m('hero.previewLabel'))}</p>
          <HeroPreview />
        </div>
      </div>
    </section>
  );
}

function Problem() {
  const { t } = useTranslation();
  const items: [string, LucideIcon][] = [
    ['tools', Layers],
    ['time', Timer],
    ['consistency', Palette],
  ];
  return (
    <Section labelledBy="problem-title">
      <SectionHeading id="problem-title" title={t(m('problem.title'))} body={t(m('problem.body'))} />
      <ul className="grid gap-6 md:grid-cols-3">
        {items.map(([key, Icon]) => (
          <li key={key} className="reveal">
            <Card className="h-full">
              <span className="mb-4 grid size-11 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
                <Icon className="size-5" aria-hidden />
              </span>
              <h3 className="text-lg font-semibold text-foreground">{t(m(`problem.items.${key}.title`))}</h3>
              <p className="mt-2 text-muted-foreground">{t(m(`problem.items.${key}.body`))}</p>
            </Card>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Solution() {
  const { t } = useTranslation();
  const points: [string, LucideIcon][] = [
    ['brand', Palette],
    ['arabic', PenSquare],
    ['control', ShieldCheck],
  ];
  return (
    <Section labelledBy="solution-title" className="bg-surface">
      <div className="grid items-center gap-10 lg:grid-cols-2">
        <div className="reveal">
          <h2 id="solution-title" className="font-heading text-2xl font-bold leading-tight text-foreground md:text-4xl">
            {t(m('solution.title'))}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{t(m('solution.body'))}</p>
        </div>
        <ul className="flex flex-col gap-4">
          {points.map(([key, Icon]) => (
            <li key={key} className="reveal flex items-center gap-4 rounded-lg border border-border bg-background p-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary-soft text-on-primary-soft">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="text-lg font-medium text-foreground">{t(m(`solution.points.${key}`))}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

const featureItems: { key: string; Icon: LucideIcon; wide?: boolean; ai?: boolean }[] = [
  { key: 'analyst', Icon: BarChart3, wide: true },
  { key: 'content', Icon: PenSquare },
  { key: 'images', Icon: Image },
  { key: 'competitors', Icon: Swords },
  { key: 'scheduler', Icon: CalendarClock, wide: true },
  { key: 'occasions', Icon: CalendarHeart },
  { key: 'chatbot', Icon: Bot, wide: true },
  { key: 'assistant', Icon: Sparkles, wide: true, ai: true },
];

function Features() {
  const { t } = useTranslation();
  return (
    <Section id="features" labelledBy="features-title">
      <SectionHeading id="features-title" title={t(m('features.title'))} body={t(m('features.body'))} />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {featureItems.map(({ key, Icon, wide, ai }) => (
          <li key={key} className={cn('reveal', wide && 'lg:col-span-2')}>
            <Card className="transition-ui flex h-full flex-col gap-3 hover:border-border-strong hover:shadow-md">
              <span className={cn('grid size-11 place-items-center rounded-lg', ai ? 'bg-accent-soft text-accent-text' : 'bg-primary-soft text-on-primary-soft')}>
                <Icon className="size-5" aria-hidden />
              </span>
              <h3 className="text-lg font-semibold text-foreground">{t(m(`features.items.${key}.title`))}</h3>
              <p className="text-muted-foreground">{t(m(`features.items.${key}.body`))}</p>
            </Card>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Spotlight() {
  const { t } = useTranslation();
  const modes = ['manual', 'approval', 'auto'] as const;
  const campaign: [string, LucideIcon][] = [
    ['sampleOffer', Gift],
    ['sampleGreeting', Image],
    ['sampleAnnounce', PenSquare],
  ];
  return (
    <Section labelledBy="spotlight-title" className="bg-primary-soft">
      <SectionHeading id="spotlight-title" eyebrow={t(m('spotlight.eyebrow'))} title={t(m('spotlight.title'))} onSoft />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="reveal flex min-w-0 flex-col gap-4">
          <span className="grid size-11 place-items-center rounded-lg bg-primary-soft text-on-primary-soft">
            <CalendarClock className="size-5" aria-hidden />
          </span>
          <h3 className="text-xl font-semibold text-foreground">{t(m('spotlight.autopilot.title'))}</h3>
          <p className="text-muted-foreground">{t(m('spotlight.autopilot.body'))}</p>
          <ul className="flex flex-col gap-2">
            {modes.map((mode) => (
              <li
                key={mode}
                className={cn(
                  'flex items-center gap-3 rounded-md border px-3 py-2',
                  mode === 'approval' ? 'border-primary bg-primary-soft text-on-primary-soft font-medium' : 'border-border text-foreground',
                )}
              >
                {mode === 'approval' ? <Check className="size-4 shrink-0" aria-hidden /> : mode === 'manual' ? <Hand className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <Zap className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                {t(m(`spotlight.autopilot.modes.${mode}`))}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="reveal flex min-w-0 flex-col gap-4">
          <span className="grid size-11 place-items-center rounded-lg bg-accent-soft text-accent-text">
            <CalendarHeart className="size-5" aria-hidden />
          </span>
          <h3 className="text-xl font-semibold text-foreground">{t(m('spotlight.occasions.title'))}</h3>
          <p className="text-muted-foreground">{t(m('spotlight.occasions.body'))}</p>
          <div className="rounded-lg border border-border bg-background p-4">
            <p className="mb-3 flex flex-wrap items-center gap-2 font-semibold text-foreground">
              <Wand2 className="size-4 text-accent-text" aria-hidden />
              {t(m('spotlight.occasions.sample'))}
              <Badge tone="accent" className="ms-auto whitespace-normal">{t('common.aiLabel')}</Badge>
            </p>
            <ul className="flex flex-col gap-2">
              {campaign.map(([key, Icon]) => (
                <li key={key} className="flex items-center gap-2 text-foreground">
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  {t(m(`spotlight.occasions.${key}`))}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
      <p className="reveal mx-auto mt-8 flex max-w-2xl items-start justify-center gap-2 text-center text-on-primary-soft">
        <ShieldCheck className="mt-1 size-5 shrink-0" aria-hidden />
        {t(m('spotlight.sensitive'))}
      </p>
    </Section>
  );
}

function Audience() {
  const { t } = useTranslation();
  const items: [string, LucideIcon][] = [
    ['startups', Rocket],
    ['eshops', ShoppingBag],
    ['smb', Store],
    ['services', Briefcase],
    ['food', Coffee],
    ['pharmacies', Pill],
  ];
  return (
    <Section labelledBy="audience-title">
      <SectionHeading id="audience-title" title={t(m('audience.title'))} body={t(m('audience.body'))} />
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {items.map(([key, Icon]) => (
          <li key={key} className="reveal flex items-center gap-3 rounded-lg border border-border bg-surface p-4">
            <Icon className="size-6 shrink-0 text-primary" aria-hidden />
            <span className="font-medium text-foreground">{t(m(`audience.items.${key}`))}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function HowItWorks() {
  const { t } = useTranslation();
  const steps: [string, LucideIcon][] = [
    ['signup', UserPlus],
    ['brand', Palette],
    ['create', Sparkles],
  ];
  return (
    <Section id="how" labelledBy="how-title" className="bg-surface">
      <SectionHeading id="how-title" title={t(m('how.title'))} body={t(m('how.body'))} />
      <ol className="grid gap-6 md:grid-cols-3">
        {steps.map(([key, Icon], i) => (
          <li key={key} className="reveal flex flex-col items-center gap-3 text-center">
            <span className="relative grid size-14 place-items-center rounded-full bg-primary text-on-primary">
              <Icon className="size-6" aria-hidden />
              <span className="tabular absolute -top-1 -end-1 grid size-6 place-items-center rounded-full border-2 border-surface bg-foreground text-xs font-bold text-background">
                {i + 1}
              </span>
            </span>
            <h3 className="text-lg font-semibold text-foreground">{t(m(`how.steps.${key}.title`))}</h3>
            <p className="max-w-xs text-muted-foreground">{t(m(`how.steps.${key}.body`))}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function PricingPreview() {
  const { t } = useTranslation();
  const { data: plans, isLoading, isError, refetch } = usePlans();
  return (
    <Section labelledBy="pricing-preview-title">
      <SectionHeading id="pricing-preview-title" title={t(m('pricingPreview.title'))} body={t(m('pricingPreview.body'))} />
      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <div className="grid gap-6 md:grid-cols-3" aria-busy={isLoading || undefined}>
          {isLoading || !plans
            ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-96 rounded-xl" />)
            : plans.map((plan) => <PlanCard key={plan.id} plan={plan} billing="monthly" />)}
        </div>
      )}
      <div className="mt-8 flex flex-col items-center gap-2">
        <Button asChild variant="ghost">
          <Link to="/pricing">
            {t(m('pricingPreview.cta'))}
            <ArrowRight className="rtl-flip size-4" aria-hidden />
          </Link>
        </Button>
        <p className="text-sm text-muted-foreground">{t(m('pricing.placeholderNote'))}</p>
      </div>
    </Section>
  );
}

export function LandingPage() {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);
  return (
    <div ref={root}>
      <Hero />
      <Problem />
      <Solution />
      <Features />
      <Spotlight />
      <Audience />
      <HowItWorks />
      <PricingPreview />
      <FinalCta title={t(m('finalCta.title'))} body={t(m('finalCta.body'))} cta={t(m('finalCta.cta'))} />
    </div>
  );
}
