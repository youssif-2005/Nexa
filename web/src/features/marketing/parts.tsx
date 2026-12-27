import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatCurrency, formatNumber, type Lang } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { Plan } from '@/api/types';

export function Section({ id, className, children, labelledBy }: { id?: string; className?: string; children: ReactNode; labelledBy?: string }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn('scroll-mt-20 py-16 md:py-24', className)}>
      <div className="mx-auto max-w-[var(--content-site)] px-4 sm:px-6">{children}</div>
    </section>
  );
}

export function SectionHeading({ id, eyebrow, title, body, className, onSoft }: { id: string; eyebrow?: string; title: string; body?: string; className?: string; /** On a primary-soft band. */ onSoft?: boolean }) {
  return (
    <div className={cn('reveal mx-auto mb-12 max-w-2xl text-center', className)}>
      {eyebrow && <p className={cn('mb-3 text-sm font-semibold', onSoft ? 'text-on-primary-soft' : 'text-accent-text')}>{eyebrow}</p>}
      <h2 id={id} className="font-heading text-2xl font-bold leading-tight text-foreground md:text-4xl">
        {title}
      </h2>
      {body && <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{body}</p>}
    </div>
  );
}

export type Billing = 'monthly' | 'yearly';

export function PlanCard({ plan, billing, headingLevel = 3 }: { plan: Plan; billing: Billing; headingLevel?: 2 | 3 }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const price = billing === 'yearly' ? plan.yearlyMonthlyPrice : plan.monthlyPrice;
  const name = t(`marketing.pricing.plans.${plan.id}.name`);
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const isFree = plan.monthlyPrice === 0;
  return (
    <article
      className={cn(
        'relative flex flex-col rounded-xl border bg-surface p-6 shadow-sm',
        plan.recommended ? 'border-2 border-primary shadow-md' : 'border-border',
      )}
      aria-label={name}
    >
      {plan.recommended && (
        <Badge tone="primary" className="absolute -top-3 start-6">
          {t('marketing.pricing.recommended')}
        </Badge>
      )}
      <Heading className="font-heading text-xl font-bold text-foreground">{name}</Heading>
      <p className="mt-1 text-sm text-muted-foreground">{t(`marketing.pricing.plans.${plan.id}.fit`)}</p>

      <div className="mt-6 flex items-baseline gap-2">
        <span className="tabular font-heading text-4xl font-bold text-foreground">
          {isFree ? t('marketing.pricing.free') : formatCurrency(price, lang)}
        </span>
        {!isFree && <span className="text-muted-foreground">{t('marketing.pricing.perMonth')}</span>}
      </div>
      <p className="mt-1 min-h-5 text-sm text-muted-foreground">
        {!isFree && billing === 'yearly' && (
          <span className="tabular">{t('marketing.pricing.billedYearly', { total: formatCurrency(plan.yearlyMonthlyPrice * 12, lang) })}</span>
        )}
      </p>

      <p className="mt-4 rounded-md bg-accent-soft px-3 py-2 text-sm font-medium text-accent-text">
        <span className="tabular">{t('marketing.pricing.creditsPerMonth', { n: formatNumber(plan.credits, lang) })}</span>
      </p>

      <ul className="mt-6 flex flex-1 flex-col gap-3">
        {plan.highlights.map((f) => (
          <li key={f} className="flex items-start gap-2 text-foreground">
            <Check className="mt-1 size-4 shrink-0 text-success" aria-hidden />
            <span>{t(`marketing.pricing.features.${f}`)}</span>
          </li>
        ))}
      </ul>

      <Button asChild variant={plan.recommended ? 'primary' : 'secondary'} block className="mt-8">
        <Link to={`/signup?plan=${plan.id}`}>{isFree ? t('marketing.pricing.startFree') : t('marketing.pricing.choose', { plan: name })}</Link>
      </Button>
    </article>
  );
}

export function FinalCta({ title, body, cta }: { title: string; body: string; cta: string }) {
  return (
    <section aria-labelledby="final-cta-title" className="px-4 pb-16 sm:px-6 md:pb-24">
      <div className="reveal mx-auto flex max-w-[var(--content-site)] flex-col items-center gap-4 rounded-2xl bg-ai px-6 py-14 text-center text-on-ai">
        <h2 id="final-cta-title" className="font-heading text-2xl font-bold md:text-4xl">
          {title}
        </h2>
        <p className="text-lg">{body}</p>
        <Button asChild size="lg" variant="secondary" className="mt-2 border-transparent">
          <Link to="/signup">{cta}</Link>
        </Button>
      </div>
    </section>
  );
}
