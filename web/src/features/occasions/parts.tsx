import { Flag, Globe, Heart, Lock, Moon, ShoppingBag, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatHijri, formatNumber } from '@/lib/format';
import type { Occasion, OccasionType } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { useLang } from '@/features/analyst/AnalysisView';

export const typeIcon: Record<OccasionType, typeof Moon> = {
  religious: Moon,
  national: Flag,
  social: Heart,
  commercial: ShoppingBag,
  global: Globe,
  business: Store,
};

export const occasionTypes: OccasionType[] = ['religious', 'national', 'social', 'commercial', 'global', 'business'];

/** "2027-01-07" as a local date (not UTC midnight, which can shift the day). */
export const localDate = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function TypeIcon({ type, className }: { type: OccasionType; className?: string }) {
  const Icon = typeIcon[type];
  return (
    <span className={cn('grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-on-primary-soft', className)} aria-hidden>
      <Icon className="size-5" />
    </span>
  );
}

export function Countdown({ days }: { days: number }) {
  const { t } = useTranslation();
  const lang = useLang();
  const text = days === 0 ? t('occasionsPage.countdown.today') : days === 1 ? t('occasionsPage.countdown.tomorrow') : t('occasionsPage.countdown.days', { n: formatNumber(days, lang) });
  return <span className={cn('tabular text-sm font-semibold', days <= 14 ? 'text-accent-text' : 'text-muted-foreground')}>{text}</span>;
}

/** Gregorian date, plus the Hijri date for religious occasions (marked approximate when it depends on the moon). */
export function OccasionDate({ occasion }: { occasion: Occasion }) {
  const { t } = useTranslation();
  const lang = useLang();
  const d = localDate(occasion.date);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
      <time dateTime={occasion.date}>{formatDate(d, lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</time>
      {occasion.type === 'religious' && (
        <>
          <span aria-hidden>·</span>
          <span>{t('occasionsPage.hijri', { date: formatHijri(d, lang) })}</span>
          {occasion.approximate && <span className="italic">({t('occasionsPage.approximate')})</span>}
        </>
      )}
    </div>
  );
}

export function SensitiveBadge() {
  const { t } = useTranslation();
  return (
    <Badge tone="warning" icon={<Lock className="size-3.5" aria-hidden />}>
      {t('occasionsPage.sensitive')}
    </Badge>
  );
}
