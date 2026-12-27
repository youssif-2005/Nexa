import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Calendar, CalendarHeart, Check, ImageIcon, PenLine, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { api } from '@/api/client';
import { queryKeys, useBrandKit, useStyle } from '@/api/hooks';
import type { BrandColors, BrandKit } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { BrandLogo, fontVar } from '@/features/onboarding/BrandLogo';
import { ColorRow } from '@/features/onboarding/steps/BrandReview';
import type { LogoStyle } from '@/features/onboarding/store';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024;
const roles: (keyof BrandColors)[] = ['primary', 'secondary', 'accent'];
const logoStyles: LogoStyle[] = ['monogram', 'wordmark', 'badge'];

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export function BrandPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const saved = useBrandKit();
  const { data: options } = useQuery({ queryKey: ['onboarding-options'], queryFn: api.onboarding.options });
  const [draft, setDraft] = useState<BrandKit | null>(null);
  const [validity, setValidity] = useState<Record<string, boolean>>({ primary: true, secondary: true, accent: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (saved.data && !draft) setDraft(saved.data);
  }, [saved.data, draft]);

  const dirty = useMemo(() => !!draft && !!saved.data && JSON.stringify(draft) !== JSON.stringify(saved.data), [draft, saved.data]);
  if (!draft) return <SkeletonCard />;

  const patch = (p: Partial<BrandKit>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const valid = roles.every((r) => validity[r]) && draft.brand_name.trim().length > 0;

  const persist = async (kit: BrandKit) => {
    const next = await api.brand.save(kit);
    queryClient.setQueryData(queryKeys.brand, next);
    // Tools that build output from the brand re-read it.
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    void queryClient.invalidateQueries({ queryKey: ['assistant'] });
    return next;
  };

  const save = async () => {
    if (!valid || !saved.data) return;
    const before = saved.data;
    setSaving(true);
    try {
      const next = await persist({ ...draft, brand_name: draft.brand_name.trim() });
      setDraft(next);
      toast({
        tone: 'success',
        title: t('brandPage.saved'),
        description: t('brandPage.savedBody'),
        actionLabel: t('common.undo'),
        onAction: () => void persist(before).then(setDraft),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('brandPage.title')} description={t('brandPage.description')} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card className="flex flex-col gap-5">
            <h2 className="text-lg font-semibold text-foreground">{t('brandPage.identity')}</h2>
            <Field label={t('brandPage.name')} required error={draft.brand_name.trim() ? undefined : t('brandPage.nameRequired')}>
              {(a) => <Input {...a} dir="auto" maxLength={40} value={draft.brand_name} onChange={(e) => patch({ brand_name: e.target.value })} />}
            </Field>
            <LogoEditor kit={draft} onChange={(logo_url) => patch({ logo_url })} />
          </Card>

          <Card>
            <fieldset className="flex flex-col gap-4">
              <legend className="mb-2 text-lg font-semibold text-foreground">{t('brandPage.colors')}</legend>
              {roles.map((role) => (
                <ColorRow
                  key={role}
                  role={role}
                  value={draft.colors[role]}
                  onValidity={(ok) => setValidity((v) => ({ ...v, [role]: ok }))}
                  onChange={(hex) => patch({ colors: { ...draft.colors, [role]: hex } })}
                />
              ))}
            </fieldset>
          </Card>

          <Card className="flex flex-col gap-6">
            <h2 className="text-lg font-semibold text-foreground">{t('brandPage.voice')}</h2>
            {options && (
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-foreground">{t('onboarding.identity.review.fonts')}</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {options.fonts.map((f) => {
                    const checked = draft.fonts.heading === f.heading && draft.fonts.body === f.body;
                    return (
                      <label
                        key={f.id}
                        className={cn(
                          'transition-ui flex cursor-pointer flex-col gap-1 rounded-lg border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-ring-width)] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                          checked ? 'border-2 border-primary bg-primary-soft text-on-primary-soft' : 'border-border-strong bg-surface text-foreground hover:bg-surface-2',
                        )}
                      >
                        <input type="radio" name="brand-fonts" className="sr-only" checked={checked} onChange={() => patch({ fonts: { heading: f.heading, body: f.body } })} />
                        <bdi className="truncate text-lg font-bold" style={{ fontFamily: fontVar(f.heading) }}>
                          {draft.brand_name || t('common.appName')}
                        </bdi>
                        <span className="text-xs">{t('onboarding.identity.review.fontHeading', { font: f.heading })}</span>
                        <span className="text-xs">{t('onboarding.identity.review.fontBody', { font: f.body })}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
            <ChoiceGroup
              legend={t('onboarding.identity.review.tone')}
              value={draft.tone}
              onChange={(v) => patch({ tone: v as BrandKit['tone'] })}
              options={(['friendly', 'formal', 'youthful', 'premium'] as const).map((v) => ({ value: v, label: t(`onboarding.tones.${v}`) }))}
            />
            <ChoiceGroup
              legend={t('onboarding.identity.review.language')}
              value={draft.language}
              onChange={(v) => patch({ language: v as BrandKit['language'] })}
              options={(['egyptian', 'msa', 'english'] as const).map((v) => ({ value: v, label: t(`onboarding.languages.${v}`) }))}
            />
            <StyleEditor value={draft.style} tags={options?.styleTags ?? []} onChange={(style) => patch({ style })} />
          </Card>

          <StyleLink />

          <UsedBy />

          <div className={cn('sticky bottom-20 z-[var(--z-sticky)] flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3 shadow-lg md:bottom-4', !dirty && 'hidden')} role="region" aria-label={t('brandPage.unsaved')}>
            <p className="flex-1 text-sm font-medium text-foreground">{valid ? t('brandPage.unsaved') : t('brandPage.fixFirst')}</p>
            <Button variant="ghost" size="sm" onClick={() => setDraft(saved.data ?? null)}>
              {t('brandPage.discard')}
            </Button>
            <Button size="sm" loading={saving} disabled={!valid} onClick={() => void save()}>
              {t('brandPage.save')}
            </Button>
          </div>
        </div>

        <div className="max-lg:order-first lg:sticky lg:top-[calc(var(--topbar-height)+1.5rem)] lg:self-start">
          <Previews kit={draft} />
        </div>
      </div>
    </div>
  );
}

function LogoEditor({ kit, onChange }: { kit: BrandKit; onChange: (logo: string) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  // A logo stored on the server (/api/v1/files/...) or a fresh upload not saved yet (data:).
  const uploaded = kit.logo_url.startsWith('data:') || kit.logo_url.startsWith('/api/');
  const generated = kit.logo_url.startsWith('generated:') ? (kit.logo_url.slice(10) as LogoStyle) : !kit.logo_url ? 'monogram' : null;

  const onFile = async (file?: File) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError(t('brandPage.logo.badType'));
    if (file.size > MAX_BYTES) return setError(t('brandPage.logo.tooLarge'));
    setError(null);
    onChange(await readAsDataUrl(file));
  };

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium text-foreground">{t('brandPage.logo.title')}</legend>
      <div className="flex flex-wrap items-center gap-4">
        <BrandSurface colors={kit.colors} className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-border" style={{ background: 'var(--brand-secondary)' }}>
          <BrandLogo logo={kit.logo_url} name={kit.brand_name} alt={t('brandPage.logo.current', { name: kit.brand_name })} className="size-full p-2" />
        </BrandSurface>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
              <Upload className="size-4" aria-hidden />
              {uploaded ? t('brandPage.logo.replace') : t('brandPage.logo.upload')}
            </Button>
            {uploaded && (
              <Button variant="ghost" size="sm" onClick={() => onChange('generated:monogram')}>
                <Trash2 className="size-4" aria-hidden />
                {t('brandPage.logo.remove')}
              </Button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{t('brandPage.logo.help')}</p>
          <input ref={input} type="file" accept={IMAGE_TYPES.join(',')} className="sr-only" tabIndex={-1} onChange={(e) => void onFile(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div>
        <p className="mb-2 text-sm text-muted-foreground">{t('brandPage.logo.orGenerated')}</p>
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t('brandPage.logo.orGenerated')}>
          {logoStyles.map((s) => {
            const checked = generated === s && !uploaded;
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => onChange(`generated:${s}`)}
                className={cn('transition-ui flex flex-col items-center gap-1 rounded-lg border p-2', checked ? 'border-2 border-primary bg-primary-soft text-on-primary-soft' : 'border-border-strong text-foreground hover:bg-surface-2')}
              >
                <BrandSurface colors={kit.colors} className="grid size-16 place-items-center overflow-hidden rounded-md" style={{ background: 'var(--brand-secondary)' }}>
                  <BrandLogo logo={`generated:${s}`} name={kit.brand_name} alt="" className="size-full" />
                </BrandSurface>
                <span className="flex items-center gap-1 text-xs font-medium">
                  {checked && <Check className="size-3.5" aria-hidden />}
                  {t(`brandPage.logo.styles.${s}`)}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{t('brandPage.logo.aiNote')}</p>
      </div>
    </fieldset>
  );
}

function StyleEditor({ value, tags, onChange }: { value: string; tags: string[]; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const words = value
    .split(/[,،]/)
    .map((w) => w.trim())
    .filter(Boolean);
  const toggle = (label: string) => {
    const has = words.includes(label);
    onChange((has ? words.filter((w) => w !== label) : [...words, label]).join('، '));
  };
  return (
    <div className="flex flex-col gap-3">
      <Field label={t('brandPage.style')} help={t('brandPage.styleHelp')}>
        {(a) => <Input {...a} dir="auto" maxLength={120} value={value} onChange={(e) => onChange(e.target.value)} />}
      </Field>
      <div className="flex flex-wrap gap-2" aria-label={t('brandPage.styleSuggestions')} role="group">
        {tags.map((id) => {
          const label = t(`onboarding.styleTags.${id}`);
          const on = words.includes(label);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(label)}
              className={cn('transition-ui rounded-full border px-3 py-1 text-sm', on ? 'border-primary bg-primary-soft text-on-primary-soft' : 'border-border-strong text-foreground hover:bg-surface-2')}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function UsedBy() {
  const { t } = useTranslation();
  const tools = [
    { to: '/app/content', icon: PenLine, key: 'content' },
    { to: '/app/images', icon: ImageIcon, key: 'images' },
    { to: '/app/scheduler', icon: Calendar, key: 'scheduler' },
    { to: '/app/occasions', icon: CalendarHeart, key: 'occasions' },
    { to: '/app/assistant', icon: Bot, key: 'assistant' },
  ] as const;
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t('brandPage.usedBy.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('brandPage.usedBy.body')}</p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {tools.map(({ to, icon: Icon, key }) => (
          <li key={key}>
            <Link to={to} className="transition-ui inline-flex items-center gap-2 rounded-full border border-border-strong px-3 py-1.5 text-sm text-foreground hover:bg-surface-2">
              <Icon className="size-4 text-muted-foreground" aria-hidden />
              {t(`brandPage.usedBy.${key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Previews({ kit }: { kit: BrandKit }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<'post' | 'ad'>('post');
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-foreground">{t('brandPage.preview.title')}</h2>
        <div className="flex rounded-md border border-border bg-surface-2 p-0.5" role="radiogroup" aria-label={t('brandPage.preview.title')}>
          {(['post', 'ad'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn('transition-ui rounded-sm px-3 py-1 text-sm font-medium', kind === k ? 'bg-surface text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              {t(`brandPage.preview.${k}`)}
            </button>
          ))}
        </div>
      </div>
      {kind === 'post' ? <SamplePost kit={kit} /> : <SampleAd kit={kit} />}
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {t('brandPage.preview.note')}
      </p>
    </div>
  );
}

/** Sample text in the brand's own language and tone (customer-facing content). */
function useSample(kit: BrandKit) {
  const { t } = useTranslation();
  const lng = kit.language === 'english' ? 'en' : 'ar';
  const name = `\u2068${kit.brand_name}\u2069`;
  const s = (k: string) => t(`brandPage.samples.${kit.language}.${k}`, { lng, name });
  return { lng, dir: lng === 'ar' ? 'rtl' : 'ltr', caption: t(`brandPage.samples.${kit.language}.tones.${kit.tone}`, { lng, name }), cta: s('cta'), adTitle: s('adTitle'), adOffer: s('adOffer') } as const;
}

function SamplePost({ kit }: { kit: BrandKit }) {
  const { t } = useTranslation();
  const sample = useSample(kit);
  const heading = fontVar(kit.fonts.heading);
  const body = fontVar(kit.fonts.body);
  return (
    <BrandSurface colors={kit.colors} lang={sample.lng} dir={sample.dir} className="overflow-hidden rounded-xl border border-border shadow-md" style={{ background: 'var(--brand-secondary)', color: 'var(--brand-on-secondary)' }} aria-label={t('brandPage.preview.postLabel')} role="img">
      <div className="flex items-center gap-3 p-3">
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-surface">
          <BrandLogo logo={kit.logo_url} name={kit.brand_name} alt="" className="size-full scale-[0.6]" />
        </span>
        <span className="truncate font-semibold" style={{ fontFamily: heading }}>
          {kit.brand_name}
        </span>
      </div>
      <div className="flex aspect-[4/3] flex-col items-start justify-end gap-3 p-5" style={{ background: 'var(--brand-primary)', color: 'var(--brand-on-primary)' }}>
        <p className="text-2xl font-bold leading-tight" style={{ fontFamily: heading }}>
          {sample.adTitle}
        </p>
        <span className="rounded-md px-4 py-2 text-sm font-semibold" style={{ background: 'var(--brand-accent)', color: 'var(--brand-on-accent)', fontFamily: body }}>
          {sample.cta}
        </span>
      </div>
      <p className="whitespace-pre-line p-3 text-sm" style={{ fontFamily: body }}>
        {sample.caption}
      </p>
    </BrandSurface>
  );
}

function SampleAd({ kit }: { kit: BrandKit }) {
  const { t } = useTranslation();
  const sample = useSample(kit);
  const heading = fontVar(kit.fonts.heading);
  const body = fontVar(kit.fonts.body);
  return (
    <BrandSurface colors={kit.colors} lang={sample.lng} dir={sample.dir} className="relative flex aspect-square flex-col justify-between overflow-hidden rounded-xl border border-border p-6 shadow-md" style={{ background: 'var(--brand-primary)', color: 'var(--brand-on-primary)' }} aria-label={t('brandPage.preview.adLabel')} role="img">
      <span className="absolute -end-16 -top-16 size-48 rounded-full opacity-90" style={{ background: 'var(--brand-accent)' }} aria-hidden />
      <span className="absolute -bottom-12 -end-12 size-32 rounded-full opacity-40" style={{ background: 'var(--brand-secondary)' }} aria-hidden />
      <span className="relative grid size-14 place-items-center overflow-hidden rounded-full border-2" style={{ background: 'var(--brand-secondary)', borderColor: 'var(--brand-secondary)' }}>
        <BrandLogo logo={kit.logo_url} name={kit.brand_name} alt="" className="size-full scale-75" />
      </span>
      <div className="relative flex flex-col items-start gap-3">
        <span className="rounded-full px-3 py-1 text-sm font-bold" style={{ background: 'var(--brand-secondary)', color: 'var(--brand-primary-on-secondary)', fontFamily: body }}>
          {sample.adOffer}
        </span>
        <p className="text-3xl font-bold leading-tight" style={{ fontFamily: heading }}>
          {sample.adTitle}
        </p>
        <span className="rounded-md px-5 py-2.5 font-semibold" style={{ background: 'var(--brand-accent)', color: 'var(--brand-on-accent)', fontFamily: body }}>
          {sample.cta}
        </span>
        <span className="text-sm opacity-90" style={{ fontFamily: body }}>
          {kit.brand_name}
        </span>
      </div>
    </BrandSurface>
  );
}

/** Entry to style learning: what MINTA learned from the owner's previous posts, or an invitation to start. */
function StyleLink() {
  const { t } = useTranslation();
  const style = useStyle();
  const profile = style.data?.profile;
  const locked = profile ? Object.values(profile.fields).filter((f) => f.locked).length : 0;
  return (
    <Card className="flex flex-wrap items-center gap-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text" aria-hidden>
        <Wand2 className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold text-foreground">{t('brandPage.styleLearn.title')}</h2>
        <p className="text-sm text-muted-foreground">{profile ? t('brandPage.styleLearn.have', { n: profile.screenshotCount, locked }) : t('brandPage.styleLearn.none')}</p>
      </div>
      <Button variant={profile ? 'secondary' : 'primary'} asChild>
        <Link to="/app/brand/style">{profile ? t('brandPage.styleLearn.open') : t('brandPage.styleLearn.start')}</Link>
      </Button>
    </Card>
  );
}
