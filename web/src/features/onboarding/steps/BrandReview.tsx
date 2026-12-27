import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { isHex, readableOn } from '@/lib/color';
import { api } from '@/api/client';
import { errorText } from '@/app/apiErrors';
import type { BrandColors } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';
import { StepShell, WizardFooter } from '../parts';
import { finalModels } from '../models';
import { useOnboarding } from '../store';
import { BrandLogo, fontVar } from '../BrandLogo';

type Role = keyof BrandColors;
const roles: Role[] = ['primary', 'secondary', 'accent'];

/** One brand color: native color picker + hex field. Warns when text on it can't reach AA. */
export function ColorRow({ role, value, onChange, onValidity }: { role: Role; value: string; onChange: (hex: string) => void; onValidity: (ok: boolean) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = isHex(text);
  const roleLabel = t(`onboarding.identity.review.colorRoles.${role}`);
  const lowContrast = valid && role !== 'secondary' && !readableOn(text).passesAA;
  const hintId = `color-${role}-hint`;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-foreground">{roleLabel}</span>
      <div className="flex items-center gap-3">
        <input
          type="color"
          value={isHex(value) && value.length === 7 ? value : undefined}
          onChange={(e) => {
            const hex = e.target.value.toUpperCase();
            setText(hex);
            onValidity(true);
            onChange(hex);
          }}
          aria-label={t('onboarding.identity.review.pickLabel', { role: roleLabel })}
          className="h-11 w-14 shrink-0 cursor-pointer rounded-md border border-border-strong bg-surface p-1"
        />
        <Input
          value={text}
          dir="ltr"
          maxLength={9}
          spellCheck={false}
          aria-label={t('onboarding.identity.review.hexLabel', { role: roleLabel })}
          aria-invalid={!valid || undefined}
          aria-describedby={!valid || lowContrast ? hintId : undefined}
          className="tabular max-w-36 text-start font-mono uppercase"
          onChange={(e) => {
            // Pasting a whole code after the # that is already there must not leave two # signs.
            const v = `#${e.target.value.replace(/[^0-9a-f]/gi, '').slice(0, 6)}`;
            setText(v);
            const ok = isHex(v);
            onValidity(ok);
            if (ok) onChange(v.toUpperCase());
          }}
        />
      </div>
      {!valid && (
        <p id={hintId} className="text-sm text-danger">
          {t('onboarding.identity.review.hexInvalid')} <span className="ltr-run font-mono">{t('onboarding.identity.review.hexExample')}</span>
        </p>
      )}
      {lowContrast && (
        <p id={hintId} className="flex items-start gap-1.5 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          {t('onboarding.identity.review.contrastWarn')}
        </p>
      )}
    </div>
  );
}

/** Live post preview in the customer's colors (inside BrandSurface only). */
function PostPreview() {
  const { t } = useTranslation();
  const { brand, business } = useOnboarding();
  if (!brand.colors) return null;
  const heading = fontVar(brand.fonts?.heading);
  const body = fontVar(brand.fonts?.body);
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-foreground">{t('onboarding.identity.review.preview')}</p>
      <BrandSurface colors={brand.colors} className="overflow-hidden rounded-xl border border-border shadow-md" style={{ background: 'var(--brand-secondary)', color: 'var(--brand-on-secondary)' }}>
        <div className="flex items-center gap-3 p-3">
          <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-surface">
            <BrandLogo logo={brand.logo} name={business.name} alt="" className="size-full scale-[0.6]" />
          </span>
          <span className="truncate font-semibold" style={{ fontFamily: heading }} dir="auto">
            {business.name}
          </span>
        </div>
        <div className="flex aspect-[4/3] flex-col items-start justify-end gap-3 p-5" style={{ background: 'var(--brand-primary)', color: 'var(--brand-on-primary)' }}>
          <p className="text-2xl font-bold leading-tight" style={{ fontFamily: heading }} dir="auto">
            {t('onboarding.identity.review.previewCaption')}
          </p>
          <span className="rounded-md px-4 py-2 text-sm font-semibold" style={{ background: 'var(--brand-accent)', color: 'var(--brand-on-accent)', fontFamily: body }}>
            {t('onboarding.identity.review.previewCta')}
          </span>
        </div>
        <p className="p-3 text-sm" style={{ fontFamily: body }} dir="auto">
          {business.description}
        </p>
      </BrandSurface>
    </div>
  );
}

/** Brand Kit review: everything editable, live preview, confirm. Shared by Path A and Path B. */
export function BrandReview() {
  const { t } = useTranslation();
  const { brand, business, identity, setBrand, setIdentity, next } = useOnboarding();
  const setOnboardingComplete = useSessionStore((s) => s.setOnboardingComplete);
  const { data: options } = useQuery({ queryKey: ['onboarding-options'], queryFn: api.onboarding.options });
  const [validity, setValidity] = useState<Record<Role, boolean>>({ primary: true, secondary: true, accent: true });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  const title = identity.manual
    ? t('onboarding.identity.review.titleManual')
    : identity.path === 'new'
      ? t('onboarding.identity.review.titleNew')
      : t('onboarding.identity.review.title');

  const confirm = async () => {
    if (roles.some((r) => !validity[r])) return setError(t('onboarding.identity.review.colorsInvalid'));
    if (!brand.tone) return setError(t('onboarding.identity.review.toneRequired'));
    setError(null);
    // Both required steps are done: save now, so leaving here never loses the brand. The rest is optional.
    const models = finalModels(useOnboarding.getState(), t);
    if (!models) return setError(t('onboarding.identity.review.toneRequired'));
    setSaving(true);
    try {
      await api.onboarding.complete(models.brand, models.business, { telegram: false, files: [] });
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'onboarding-options' });
    } catch (e) {
      return setError(errorText(e));
    } finally {
      setSaving(false);
    }
    setOnboardingComplete(true);
    toast({ tone: 'success', title: t('onboarding.identity.review.confirmed') });
    next();
  };

  const backStage = identity.path === 'new' ? 'pick' : 'upload';

  return (
    <StepShell
      title={title}
      subtitle={t('onboarding.identity.review.subtitle')}
      wide
      footer={<WizardFooter onBack={() => setIdentity({ stage: backStage })} nextLabel={t('onboarding.identity.review.confirm')} onNext={() => void confirm()} nextLoading={saving} />}
    >
      {identity.lowConfidence && (
        <div role="status" className="mb-6 flex items-start gap-3 rounded-md border border-warning bg-warning-soft p-4 text-on-warning-soft">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p>{t('onboarding.identity.review.lowConfidence')}</p>
        </div>
      )}
      {!identity.manual && (
        <Badge tone="accent" className="mb-6 whitespace-normal" icon={<Sparkles className="size-3.5" aria-hidden />}>
          {t('onboarding.identity.review.aiNote')}
        </Badge>
      )}
      {error && (
        <p role="alert" className="mb-6 rounded-md border border-danger bg-danger-soft p-3 text-on-danger-soft">
          {error}
        </p>
      )}

      <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-8">
          <fieldset className="flex flex-col gap-4">
            <legend className="mb-2 text-base font-semibold text-foreground">{t('onboarding.identity.review.colors')}</legend>
            {brand.colors &&
              roles.map((role) => (
                <ColorRow
                  key={role}
                  role={role}
                  value={brand.colors![role]}
                  onValidity={(ok) => setValidity((v) => ({ ...v, [role]: ok }))}
                  onChange={(hex) => setBrand({ colors: { ...brand.colors!, [role]: hex } })}
                />
              ))}
          </fieldset>

          {options && (
            <ChoiceGroup
              multiple
              legend={t('onboarding.identity.review.style')}
              value={brand.styleTags}
              onChange={(styleTags) => setBrand({ styleTags })}
              options={options.styleTags.map((id) => ({ value: id, label: t(`onboarding.styleTags.${id}`) }))}
            />
          )}

          <ChoiceGroup
            legend={t('onboarding.identity.review.tone')}
            value={brand.tone ?? ''}
            onChange={(v) => setBrand({ tone: v as never })}
            options={(['friendly', 'formal', 'youthful', 'premium'] as const).map((v) => ({ value: v, label: t(`onboarding.tones.${v}`) }))}
          />

          <ChoiceGroup
            legend={t('onboarding.identity.review.language')}
            value={brand.language}
            onChange={(v) => setBrand({ language: v as never })}
            options={(['egyptian', 'msa', 'english'] as const).map((v) => ({ value: v, label: t(`onboarding.languages.${v}`) }))}
          />

          {options && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-foreground">{t('onboarding.identity.review.fonts')}</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {options.fonts.map((f) => {
                  const checked = brand.fonts?.id === f.id;
                  return (
                    <label
                      key={f.id}
                      className={cn(
                        'transition-ui flex cursor-pointer flex-col gap-1 rounded-lg border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-ring-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                        checked ? 'border-2 border-primary bg-primary-soft text-on-primary-soft' : 'border-border-strong bg-surface text-foreground hover:bg-surface-2',
                      )}
                    >
                      <input type="radio" name="fonts" className="sr-only" checked={checked} onChange={() => setBrand({ fonts: f })} />
                      <span className="text-lg font-bold" style={{ fontFamily: fontVar(f.heading) }}>
                        {business.name || t('common.appName')}
                      </span>
                      <span className="text-xs">{t('onboarding.identity.review.fontHeading', { font: f.heading })}</span>
                      <span className="text-xs">{t('onboarding.identity.review.fontBody', { font: f.body })}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
        </div>

        <div className="lg:sticky lg:top-6 lg:self-start">
          <PostPreview />
        </div>
      </div>
    </StepShell>
  );
}
