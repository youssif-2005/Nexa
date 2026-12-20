import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Palette, Sparkles, Upload, Wand2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber, type Lang } from '@/lib/format';
import { shrinkImage } from '@/lib/image';
import { api } from '@/api/client';
import type { BusinessType } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { AiProgress } from '@/components/ui/AiProgress';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { toast } from '@/stores/toast';
import { StepShell, WizardFooter } from '../parts';
import { useOnboarding, type LogoStyle } from '../store';
import { GeneratedLogo } from '../BrandLogo';
import { BrandReview } from './BrandReview';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

const useBusinessType = (): BusinessType => {
  const type = useOnboarding((s) => s.business.type);
  return type || 'other';
};

function ChoosePath() {
  const { t } = useTranslation();
  const { identity, setIdentity, business, back } = useOnboarding();
  const [error, setError] = useState(false);
  return (
    <StepShell
      title={t('onboarding.identity.question')}
      subtitle={t('onboarding.identity.subtitle')}
      footer={
        <WizardFooter
          onBack={back}
          onNext={() => {
            if (!identity.path) return setError(true);
            if (identity.path === 'existing') setIdentity({ stage: 'upload' });
            else
              setIdentity({
                stage: 'questionnaire',
                questionnaire: { ...identity.questionnaire, description: identity.questionnaire.description || business.description },
              });
          }}
        />
      }
    >
      <ChoiceGroup
        variant="cards"
        legend={t('onboarding.identity.question')}
        hideLegend
        value={identity.path ?? ''}
        onChange={(v) => {
          setError(false);
          setIdentity({ path: v as 'existing' | 'new' });
        }}
        error={error ? t('onboarding.nav.required') : undefined}
        options={[
          { value: 'existing', label: t('onboarding.identity.existing'), description: t('onboarding.identity.existingBody'), icon: <Upload className="size-5" /> },
          { value: 'new', label: t('onboarding.identity.new'), description: t('onboarding.identity.newBody'), icon: <Wand2 className="size-5" /> },
        ]}
      />
    </StepShell>
  );
}

function UploadStage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { brand, business, identity, setBrand, setIdentity } = useOnboarding();
  const type = useBusinessType();
  const logoInput = useRef<HTMLInputElement>(null);
  const materialsInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasLogo = brand.logo && !brand.logo.startsWith('generated:');

  const onLogo = async (file?: File) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError(t('onboarding.identity.upload.badType'));
    if (file.size > MAX_BYTES) return setError(t('onboarding.identity.upload.tooLarge'));
    setError(null);
    setBusy(true);
    try {
      setBrand({ logo: await shrinkImage(file) });
    } catch {
      setError(t('onboarding.identity.upload.readFailed'));
    } finally {
      setBusy(false);
    }
  };

  const pickManually = async () => {
    const [palettes, options] = await Promise.all([api.onboarding.palettes(type), api.onboarding.options()]);
    setBrand({ colors: palettes[0], fonts: brand.fonts ?? options.fonts[0], tone: brand.tone ?? 'friendly' });
    setIdentity({ manual: true, lowConfidence: false, stage: 'review' });
  };

  return (
    <StepShell
      title={t('onboarding.identity.upload.title')}
      subtitle={t('onboarding.identity.upload.subtitle')}
      footer={
        <WizardFooter
          onBack={() => setIdentity({ stage: 'choose' })}
          nextLabel={t('onboarding.identity.upload.analyze')}
          onNext={() => {
            if (!hasLogo) return setError(t('onboarding.identity.upload.logoRequired'));
            setIdentity({ manual: false, stage: 'analyzing' });
          }}
        />
      }
    >
      <div className="flex flex-col gap-6">
        <div>
          <p className="mb-2 text-sm font-medium text-foreground">{t('onboarding.identity.upload.logo')}</p>
          <div
            className={cn('flex flex-col items-center gap-4 rounded-lg border-2 border-dashed p-6 text-center sm:flex-row sm:text-start', error ? 'border-danger bg-danger-soft' : 'border-border-strong bg-surface')}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void onLogo(e.dataTransfer.files[0]);
            }}
          >
            <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface-2">
              {hasLogo ? (
                <img src={brand.logo} alt={t('onboarding.identity.upload.logoAlt', { name: business.name })} className="size-full object-contain p-2" />
              ) : (
                <ImagePlus className="size-8 text-muted-foreground" aria-hidden />
              )}
            </div>
            <div className="flex flex-1 flex-col items-center gap-2 sm:items-start">
              <p className="text-sm text-muted-foreground">{t('onboarding.identity.upload.logoHint')}</p>
              <Button variant="secondary" size="sm" loading={busy} onClick={() => logoInput.current?.click()}>
                {t(hasLogo ? 'onboarding.identity.upload.logoReplace' : 'onboarding.identity.upload.logoBrowse')}
              </Button>
              <input ref={logoInput} type="file" accept={IMAGE_TYPES.join(',')} className="sr-only" tabIndex={-1} onChange={(e) => void onLogo(e.target.files?.[0])} />
            </div>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-foreground">
            {t('onboarding.identity.upload.materials')} <span className="font-normal text-muted-foreground">({t('common.optional')})</span>
          </p>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-4">
            <Button variant="secondary" size="sm" onClick={() => materialsInput.current?.click()}>
              <ImagePlus className="size-4" aria-hidden />
              {t('onboarding.identity.upload.materialsBrowse')}
            </Button>
            <span className="text-sm text-muted-foreground">
              {identity.materials.length
                ? t('onboarding.identity.upload.materialsCount', { n: formatNumber(identity.materials.length, lang) })
                : t('onboarding.identity.upload.materialsHint')}
            </span>
            {identity.materials.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setIdentity({ materials: [] })}>
                <X className="size-4" aria-hidden />
                {t('onboarding.identity.upload.clearMaterials')}
              </Button>
            )}
            <input
              ref={materialsInput}
              type="file"
              multiple
              accept={IMAGE_TYPES.join(',')}
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => {
                const names = Array.from(e.target.files ?? [])
                  .filter((f) => IMAGE_TYPES.includes(f.type))
                  .map((f) => f.name);
                setIdentity({ materials: [...identity.materials, ...names].slice(0, 10) });
              }}
            />
          </div>
        </div>

        <Button variant="ghost" className="self-start" onClick={() => void pickManually()}>
          <Palette className="size-4" aria-hidden />
          {t('onboarding.identity.upload.manual')}
        </Button>
      </div>
    </StepShell>
  );
}

/** Runs an async AI call once per mount (safe under StrictMode double effects). */
function useRunOnce(run: () => Promise<void>) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function AnalyzingStage() {
  const { t } = useTranslation();
  const type = useBusinessType();
  const { brand, setBrand, setIdentity } = useOnboarding();
  useRunOnce(async () => {
    try {
      const [result, options] = await Promise.all([api.onboarding.analyzeLogo(brand.logo, type), api.onboarding.options()]);
      setBrand({ colors: result.colors, styleTags: result.styleTags, tone: result.tone, fonts: brand.fonts ?? options.fonts[0] });
      setIdentity({ lowConfidence: result.lowConfidence, stage: 'review' });
    } catch {
      toast({ tone: 'error', title: t('states.aiFailedTitle') });
      setIdentity({ stage: 'upload' });
    }
  });
  const stages = (['read', 'colors', 'style', 'tone'] as const).map((k) => t(`onboarding.identity.analyzing.stages.${k}`));
  return (
    <StepShell title={t('onboarding.identity.title')}>
      <AiProgress title={t('onboarding.identity.analyzing.title')} stages={stages} duration={3000} />
    </StepShell>
  );
}

function QuestionnaireStage() {
  const { t } = useTranslation();
  const { identity, setIdentity } = useOnboarding();
  const q = identity.questionnaire;
  const [errors, setErrors] = useState<{ description?: string; words?: string }>({});
  const setQ = (patch: Partial<typeof q>) => setIdentity({ questionnaire: { ...q, ...patch } });

  const submit = () => {
    const next = {
      description: q.description.trim() ? undefined : t('onboarding.identity.questionnaire.errors.descriptionRequired'),
      words: q.words.some((w) => w.trim()) ? undefined : t('onboarding.identity.questionnaire.errors.wordsRequired'),
    };
    setErrors(next);
    if (!next.description && !next.words) setIdentity({ stage: 'building' });
  };

  return (
    <StepShell
      title={t('onboarding.identity.questionnaire.title')}
      subtitle={t('onboarding.identity.questionnaire.subtitle')}
      footer={<WizardFooter onBack={() => setIdentity({ stage: 'choose' })} nextLabel={t('onboarding.identity.questionnaire.build')} onNext={submit} />}
    >
      <div className="flex flex-col gap-6">
        <Field label={t('onboarding.identity.questionnaire.description')} error={errors.description} required>
          {(a) => <Textarea {...a} rows={3} dir="auto" value={q.description} onChange={(e) => setQ({ description: e.target.value })} />}
        </Field>
        <fieldset className="flex flex-col gap-2" aria-describedby="words-help">
          <legend className="mb-2 text-sm font-medium text-foreground">{t('onboarding.identity.questionnaire.words')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {q.words.map((w, i) => (
              <Input
                key={i}
                dir="auto"
                aria-label={t('onboarding.identity.questionnaire.word', { n: i + 1 })}
                aria-invalid={errors.words ? true : undefined}
                value={w}
                onChange={(e) => {
                  const words = [...q.words] as [string, string, string];
                  words[i] = e.target.value;
                  setQ({ words });
                }}
              />
            ))}
          </div>
          {errors.words && <p className="text-sm text-danger">{errors.words}</p>}
          <p id="words-help" className="text-sm text-muted-foreground">
            {t('onboarding.identity.questionnaire.wordsHelp')}
          </p>
        </fieldset>
        <Field label={t('onboarding.identity.questionnaire.likes')} optional>
          {(a) => <Input {...a} dir="auto" value={q.likes} placeholder={t('onboarding.identity.questionnaire.likesPlaceholder')} onChange={(e) => setQ({ likes: e.target.value })} />}
        </Field>
        <BrandBasics />
      </div>
    </StepShell>
  );
}

/** Tone and content language, asked in the questionnaire (and editable again on review). */
function BrandBasics() {
  const { t } = useTranslation();
  const { brand, setBrand } = useOnboarding();
  return (
    <>
      <ChoiceGroup
        legend={t('onboarding.identity.review.tone')}
        value={brand.tone ?? ''}
        onChange={(v) => setBrand({ tone: v as never })}
        options={(['friendly', 'formal', 'youthful', 'premium'] as const).map((v) => ({ value: v, label: t(`onboarding.tones.${v}`) }))}
        optional
      />
      <ChoiceGroup
        legend={t('onboarding.identity.review.language')}
        value={brand.language}
        onChange={(v) => setBrand({ language: v as never })}
        options={(['egyptian', 'msa', 'english'] as const).map((v) => ({ value: v, label: t(`onboarding.languages.${v}`) }))}
      />
    </>
  );
}

function BuildingStage() {
  const { t } = useTranslation();
  const type = useBusinessType();
  const { brand, setBrand, setIdentity } = useOnboarding();
  useRunOnce(async () => {
    try {
      const p = await api.onboarding.buildBrand({ type, tone: brand.tone ?? undefined });
      setIdentity({ proposal: { logos: p.logos, palettes: p.palettes, fonts: p.fonts }, stage: 'pick' });
      setBrand({ colors: p.palettes[0], fonts: p.fonts[0], tone: p.tone, styleTags: p.styleTags, logo: `generated:${p.logos[0]}` });
    } catch {
      toast({ tone: 'error', title: t('states.aiFailedTitle') });
      setIdentity({ stage: 'questionnaire' });
    }
  });
  const stages = (['understand', 'logo', 'colors', 'fonts'] as const).map((k) => t(`onboarding.identity.building.stages.${k}`));
  return (
    <StepShell title={t('onboarding.identity.title')}>
      <AiProgress title={t('onboarding.identity.building.title')} stages={stages} duration={3000} />
    </StepShell>
  );
}

function PickStage() {
  const { t } = useTranslation();
  const { brand, business, identity, setBrand, setIdentity } = useOnboarding();
  const proposal = identity.proposal;
  if (!proposal || !brand.colors) return <BuildingStage />;
  const currentLogo = brand.logo.replace('generated:', '') as LogoStyle;

  return (
    <StepShell
      title={t('onboarding.identity.pick.title')}
      subtitle={t('onboarding.identity.pick.subtitle')}
      wide
      footer={<WizardFooter onBack={() => setIdentity({ stage: 'questionnaire' })} nextLabel={t('onboarding.identity.pick.continue')} onNext={() => setIdentity({ stage: 'review' })} />}
    >
      <div className="flex flex-col gap-8">
        <fieldset>
          <legend className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
            {t('onboarding.identity.pick.logos')}
            <Badge tone="accent" icon={<Sparkles className="size-3.5" aria-hidden />}>
              {t('onboarding.identity.pick.preliminary')}
            </Badge>
          </legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {proposal.logos.map((style) => (
              <label
                key={style}
                className={cn(
                  'transition-ui flex cursor-pointer flex-col gap-3 rounded-lg border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-ring-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                  currentLogo === style ? 'border-2 border-primary bg-primary-soft' : 'border-border-strong bg-surface hover:bg-surface-2',
                )}
              >
                <input type="radio" name="logo" className="sr-only" checked={currentLogo === style} onChange={() => setBrand({ logo: `generated:${style}` })} />
                <BrandSurface colors={brand.colors!} className="grid h-28 place-items-center rounded-md" style={{ background: 'var(--brand-secondary)' }}>
                  <GeneratedLogo style={style} name={business.name} label={t(`onboarding.identity.pick.logoStyles.${style}`)} />
                </BrandSurface>
                <span className={cn('text-center text-sm font-medium', currentLogo === style ? 'text-on-primary-soft' : 'text-foreground')}>
                  {t(`onboarding.identity.pick.logoStyles.${style}`)}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{t('onboarding.identity.pick.preliminaryNote')}</p>
        </fieldset>

        <fieldset>
          <legend className="mb-3 text-sm font-medium text-foreground">{t('onboarding.identity.pick.palettes')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {proposal.palettes.map((palette, i) => {
              const checked = brand.colors?.primary === palette.primary && brand.colors?.accent === palette.accent;
              return (
                <label
                  key={i}
                  className={cn(
                    'transition-ui flex cursor-pointer items-center gap-3 rounded-lg border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-ring-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                    checked ? 'border-2 border-primary bg-primary-soft' : 'border-border-strong bg-surface hover:bg-surface-2',
                  )}
                >
                  <input type="radio" name="palette" className="sr-only" checked={checked} onChange={() => setBrand({ colors: palette })} />
                  <BrandSurface colors={palette} className="flex overflow-hidden rounded-md border border-border" aria-hidden>
                    {(['primary', 'secondary', 'accent'] as const).map((k) => (
                      <span key={k} className="size-8" style={{ background: `var(--brand-${k})` }} />
                    ))}
                  </BrandSurface>
                  <span className={cn('text-sm font-medium', checked ? 'text-on-primary-soft' : 'text-foreground')}>{t('onboarding.identity.pick.palette', { n: i + 1 })}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
    </StepShell>
  );
}

/** Step 2: brand identity, with the "do you already have one?" branch (Path A / Path B). */
export function IdentityStep() {
  const stage = useOnboarding((s) => s.identity.stage);
  switch (stage) {
    case 'upload':
      return <UploadStage key="upload" />;
    case 'analyzing':
      return <AnalyzingStage key="analyzing" />;
    case 'questionnaire':
      return <QuestionnaireStage key="questionnaire" />;
    case 'building':
      return <BuildingStage key="building" />;
    case 'pick':
      return <PickStage key="pick" />;
    case 'review':
      return <BrandReview key="review" />;
    default:
      return <ChoosePath key="choose" />;
  }
}
