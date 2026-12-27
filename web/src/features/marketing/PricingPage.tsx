import { useRef, useState } from 'react';
import { BarChart3, Check, ChevronDown, Image, Info, Minus, PenSquare, CalendarHeart, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber, type Lang } from '@/lib/format';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/EmptyState';
import { usePlanFeatures, usePlans } from '@/api/hooks';
import type { PlanFeatureRow, PlanId } from '@/api/types';
import { FinalCta, PlanCard, Section, SectionHeading, type Billing } from './parts';
import { useReveal } from './useReveal';

const p = (key: string) => `marketing.pricing.${key}`;
const planOrder: PlanId[] = ['free', 'pro', 'business'];

function BillingToggle({ value, onChange }: { value: Billing; onChange: (b: Billing) => void }) {
  const { t } = useTranslation();
  const options: Billing[] = ['monthly', 'yearly'];
  return (
    <div role="group" aria-label={t(p('billingLabel'))} className="inline-flex rounded-full border border-border bg-surface p-1">
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          aria-pressed={value === opt}
          onClick={() => onChange(opt)}
          className={cn(
            'transition-ui inline-flex h-10 items-center gap-2 rounded-full px-5 font-semibold pointer-coarse:h-11',
            value === opt ? 'bg-primary text-on-primary shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t(p(opt))}
          {opt === 'yearly' && (
            <span className={cn('rounded-full px-2 py-0.5 text-xs', value === opt ? 'bg-surface text-foreground' : 'bg-success-soft text-on-success-soft')}>
              {t(p('yearlySave'))}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function CellValue({ value }: { value: PlanFeatureRow['values'][PlanId] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  if (value === true)
    return (
      <>
        <Check className="mx-auto size-5 text-success" aria-hidden />
        <span className="sr-only">{t(p('compare.included'))}</span>
      </>
    );
  if (value === false)
    return (
      <>
        <Minus className="mx-auto size-5 text-muted-foreground" aria-hidden />
        <span className="sr-only">{t(p('compare.notIncluded'))}</span>
      </>
    );
  if (value === 'unlimited') return <>{t(p('compare.unlimited'))}</>;
  return <span className="tabular font-medium">{formatNumber(value, lang)}</span>;
}

function ComparisonTable() {
  const { t } = useTranslation();
  const { data: rows, isLoading, isError, refetch } = usePlanFeatures();
  return (
    <Section labelledBy="compare-title" className="bg-surface">
      <SectionHeading id="compare-title" title={t(p('compare.title'))} />
      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : isLoading || !rows ? (
        <Skeleton className="h-[560px] rounded-xl" />
      ) : (
        <div className="reveal overflow-x-auto rounded-xl border border-border" tabIndex={0} role="region" aria-labelledby="compare-title">
          <table className="w-full min-w-[560px] border-collapse text-base">
            <caption className="sr-only">{t(p('compare.title'))}</caption>
            <thead>
              <tr className="border-b border-border bg-surface-2">
                <th scope="col" className="sticky start-0 z-[1] bg-surface-2 px-4 py-4 text-start font-semibold text-foreground">
                  {t(p('compare.feature'))}
                </th>
                {planOrder.map((id) => (
                  <th key={id} scope="col" className={cn('px-4 py-4 text-center font-heading font-bold', id === 'pro' ? 'text-on-primary-soft bg-primary-soft' : 'text-foreground')}>
                    {t(p(`plans.${id}.name`))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-border last:border-b-0">
                  <th scope="row" className="sticky start-0 z-[1] bg-background px-4 py-3 text-start font-medium text-foreground">
                    {t(p(`compare.rows.${row.id}`))}
                  </th>
                  {planOrder.map((id) => (
                    <td key={id} className={cn('bg-background px-4 py-3 text-center text-foreground')}>
                      <CellValue value={row.values[id]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

/** Demo credit costs per action (placeholders, like the prices). */
const creditCosts: { key: string; Icon: LucideIcon; cost: number }[] = [
  { key: 'post', Icon: PenSquare, cost: 1 },
  { key: 'image', Icon: Image, cost: 4 },
  { key: 'analysis', Icon: BarChart3, cost: 3 },
  { key: 'campaign', Icon: CalendarHeart, cost: 10 },
];

function CreditsExplainer() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  return (
    <Section labelledBy="credits-title">
      <div className="grid items-center gap-10 lg:grid-cols-2">
        <div className="reveal">
          <h2 id="credits-title" className="font-heading text-2xl font-bold text-foreground md:text-4xl">
            {t(p('credits.title'))}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{t(p('credits.body'))}</p>
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {creditCosts.map(({ key, Icon, cost }) => (
            <li key={key} className="reveal">
              <Card className="flex h-full items-center gap-3 p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium text-foreground">{t(p(`credits.examples.${key}`))}</span>
                  <span className="tabular text-sm text-muted-foreground">{t(p('credits.cost'), { n: formatNumber(cost, lang) })}</span>
                </span>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

const faqKeys = ['card', 'credits', 'cancel', 'publish', 'platforms'];

function Faq() {
  const { t } = useTranslation();
  return (
    <Section labelledBy="faq-title" className="bg-surface">
      <SectionHeading id="faq-title" title={t(p('faq.title'))} />
      <div className="mx-auto flex max-w-3xl flex-col gap-3">
        {faqKeys.map((key) => (
          <details key={key} className="reveal group rounded-lg border border-border bg-background">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-5 py-4 text-lg font-semibold text-foreground [&::-webkit-details-marker]:hidden">
              {t(p(`faq.items.${key}.q`))}
              <ChevronDown className="transition-ui size-5 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden />
            </summary>
            <p className="px-5 pb-5 leading-relaxed text-muted-foreground">{t(p(`faq.items.${key}.a`))}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

export function PricingPage() {
  const { t } = useTranslation();
  const [billing, setBilling] = useState<Billing>('monthly');
  const { data: plans, isLoading, isError, refetch } = usePlans();
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);

  return (
    <div ref={root}>
      <section aria-labelledby="pricing-title" className="py-16 md:py-20">
        <div className="mx-auto flex max-w-[var(--content-site)] flex-col items-center px-4 sm:px-6">
          <h1 id="pricing-title" className="font-heading text-3xl font-bold text-foreground md:text-5xl">
            {t(p('title'))}
          </h1>
          <p className="mt-4 max-w-2xl text-center text-lg text-muted-foreground">{t(p('subtitle'))}</p>
          <div className="mt-8">
            <BillingToggle value={billing} onChange={setBilling} />
          </div>
          <div className="mt-12 grid w-full gap-6 md:grid-cols-3" aria-busy={isLoading || undefined}>
            {isError ? (
              <div className="md:col-span-3">
                <ErrorState onRetry={() => void refetch()} />
              </div>
            ) : isLoading || !plans ? (
              [0, 1, 2].map((i) => <Skeleton key={i} className="h-[480px] rounded-xl" />)
            ) : (
              plans.map((plan) => <PlanCard key={plan.id} plan={plan} billing={billing} headingLevel={2} />)
            )}
          </div>
          <p className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground">
            <Info className="size-4 shrink-0" aria-hidden />
            {t(p('placeholderNote'))}
          </p>
        </div>
      </section>
      <ComparisonTable />
      <CreditsExplainer />
      <Faq />
      <div className="pt-16 md:pt-24">
        <FinalCta title={t(p('finalTitle'))} body={t(p('finalBody'))} cta={t(p('startFree'))} />
      </div>
    </div>
  );
}
