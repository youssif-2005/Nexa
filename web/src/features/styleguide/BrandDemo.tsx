import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useBrandKit } from '@/api/hooks';
import { brandTextCandidates, isHex, readableOn } from '@/lib/color';
import { formatNumber, type Lang } from '@/lib/format';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';

/** Demo samples a customer might pick, including a mid-tone that fails AA. */
const SAMPLES = ['#6B3E26', '#F3E6D8', '#C8873A', '#1D4ED8', '#22C55E', '#7A7A7A'];

export function BrandDemo() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { data: kit } = useBrandKit();
  const [primary, setPrimary] = useState<string | null>(null);
  const brandPrimary = primary ?? kit?.colors.primary ?? SAMPLES[0];
  const colors = useMemo(() => ({ ...kit?.colors, primary: brandPrimary }), [kit, brandPrimary]);
  const result = isHex(brandPrimary) ? readableOn(brandPrimary, brandTextCandidates()) : null;

  return (
    <Card className="grid gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <p className="text-foreground">{t('styleguide.demo.brandNote')}</p>
        <Field label={t('styleguide.demo.brandPrimary')}>
          {(p) => (
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={isHex(brandPrimary) && brandPrimary.length === 7 ? brandPrimary : '#000000'}
                onChange={(e) => setPrimary(e.target.value)}
                className="h-11 w-14 shrink-0 cursor-pointer rounded-md border border-border-strong bg-surface p-1"
                aria-label={t('styleguide.demo.pickColor')}
              />
              <Input {...p} dir="ltr" value={brandPrimary} onChange={(e) => setPrimary(e.target.value)} className="font-mono" />
            </div>
          )}
        </Field>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('styleguide.demo.pickColor')}>
          {SAMPLES.map((c) => (
            <BrandSurface key={c} colors={{ primary: c }}>
              <button
                type="button"
                onClick={() => setPrimary(c)}
                className="ltr-run grid h-10 min-w-20 place-items-center rounded-md border border-border bg-brand-primary px-2 font-mono text-xs text-brand-on-primary"
              >
                {c}
              </button>
            </BrandSurface>
          ))}
        </div>
        {result && (
          <p className="tabular text-sm text-muted-foreground">{t('styleguide.demo.contrast', { ratio: formatNumber(result.ratio, lang, { maximumFractionDigits: 2 }) })}</p>
        )}
        {result && !result.passesAA && (
          <p role="status" className="flex items-start gap-2 rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('styleguide.demo.brandWarning')}
          </p>
        )}
      </div>

      <BrandSurface colors={colors} className="overflow-hidden rounded-lg border border-border">
        <div className="grid h-40 place-items-center bg-brand-primary p-4 text-center text-brand-on-primary">
          <p className="font-heading text-2xl font-bold">{kit?.brand_name}</p>
          <p className="text-sm">{t('styleguide.demo.brandOffer')}</p>
        </div>
        <div className="flex items-center justify-between gap-3 bg-surface p-4">
          <p className="text-foreground">{t('styleguide.demo.brandOffer')}</p>
          <span className="rounded-full bg-brand-accent px-3 py-1 text-sm font-semibold text-brand-on-accent">{t('styleguide.demo.brandCta')}</span>
        </div>
      </BrandSurface>
    </Card>
  );
}
