import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, History, Lock, LockOpen, Pencil, Plus, RefreshCw, Sparkles, ThumbsUp, Trash2, Upload, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber, formatPercent } from '@/lib/format';
import { api } from '@/api/client';
import { ApiError } from '@/api/http';
import { useBrandKit, useStyleVersions } from '@/api/hooks';
import type { StyleField, StyleGroup, StyleSample, StyleState, StyleValues, StyleWarning } from '@/api/types';
import { AiProgress } from '@/components/ui/AiProgress';
import { Badge } from '@/components/ui/Badge';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { EmptyState, ErrorState, NoCreditsState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { fontVar } from '@/features/onboarding/BrandLogo';
import { errorText, useSetStyle } from './shared';

const GROUPS: StyleGroup[] = ['palette', 'layout', 'photoStyle', 'writingStyle', 'nearestFont', 'format'];
const FONTS = ['Readex Pro', 'IBM Plex Sans Arabic'];
const FORMATS = ['1:1', '4:5', '9:16', 'other'] as const;
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Allowed values, the same lists the server checks. Labels live in stylePage.values.<key>.<value>. */
const ENUMS = {
  layout: {
    text_position: ['top', 'center', 'bottom', 'none', 'mixed'],
    alignment: ['start', 'center', 'end', 'mixed'],
    text_weight: ['light', 'regular', 'bold', 'heavy'],
    text_style: ['plain', 'outlined', 'shadow', 'boxed', 'handwritten'],
    band_shape: ['none', 'straight', 'rounded', 'diagonal', 'wave'],
    logo_position: ['top_start', 'top_end', 'bottom_start', 'bottom_end', 'center', 'none'],
    logo_size: ['small', 'medium', 'large', 'none'],
    margins: ['tight', 'normal', 'wide'],
  },
  photoStyle: {
    lighting: ['bright', 'soft', 'natural', 'dim', 'dramatic', 'studio'],
    angle: ['top_down', 'eye_level', 'close_up', 'wide', 'angled', 'mixed'],
    saturation: ['muted', 'natural', 'vivid'],
    contrast: ['low', 'medium', 'high'],
    background: ['plain', 'textured', 'lifestyle', 'outdoor', 'studio', 'graphic'],
    subject: ['product', 'food', 'drink', 'people', 'place', 'graphic', 'text_only', 'mixed'],
  },
  writingStyle: {
    language: ['egyptian', 'msa', 'english', 'mixed'],
    formality: ['casual', 'friendly', 'formal'],
    sentence_length: ['short', 'medium', 'long'],
    emoji_use: ['none', 'few', 'many'],
    hashtag_habit: ['none', 'few', 'many'],
    hashtag_position: ['end', 'inline', 'none'],
    cta_style: ['none', 'soft', 'direct', 'question'],
  },
} as const;
const MOODS = ['warm', 'cozy', 'fresh', 'energetic', 'calm', 'luxurious', 'playful', 'minimal'] as const;

type Draft = Record<string, unknown>;

/** Starting values when the owner fills a group the analysis could not read. */
function blank(group: StyleGroup, brandColors: string[]): StyleValues[StyleGroup] {
  switch (group) {
    case 'palette':
      return { colors: brandColors.map((hex) => ({ hex, ratio: Math.round(100 / brandColors.length) / 100 })), pairs: [] };
    case 'layout':
      return { text_position: 'bottom', alignment: 'center', text_weight: 'bold', text_style: 'plain', text_color: null, band_shape: 'none', logo_position: 'bottom_end', logo_size: 'small', margins: 'normal', band: { present: false, position: null, color: null, height_ratio: 0, seen_in: 0 } };
    case 'photoStyle':
      return { lighting: 'natural', angle: 'eye_level', saturation: 'natural', contrast: 'medium', background: 'lifestyle', mood: ['warm'], subject: 'product', description: '' };
    case 'writingStyle':
      return { language: 'egyptian', formality: 'friendly', sentence_length: 'short', emoji_use: 'few', hashtag_habit: 'few', hashtag_position: 'end', cta_style: 'soft', example_phrasings: [] };
    case 'nearestFont':
      return 'IBM Plex Sans Arabic';
    case 'format':
      return '1:1';
  }
}

// ---------- step 2: review ----------

export function ReviewView({ state, onUploadMore, onCompare }: { state: StyleState; onUploadMore: () => void; onCompare: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const setStyle = useSetStyle();
  const [analyzing, setAnalyzing] = useState(false);
  const profile = state.profile;

  const analyze = async () => {
    setAnalyzing(true);
    try {
      const next = await api.style.analyze();
      setStyle(next);
      toast({ tone: next.profile?.aiUnavailable ? 'warning' : 'success', title: next.profile?.aiUnavailable ? t('stylePage.review.aiDownTitle') : t('stylePage.review.analyzed') });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('stylePage.errors.generic')) });
    } finally {
      setAnalyzing(false);
    }
  };

  if (analyzing)
    return (
      <Card>
        <AiProgress title={t('stylePage.review.analyzing')} stages={t('stylePage.review.stages', { returnObjects: true }) as string[]} duration={12000} />
      </Card>
    );

  if (!profile)
    return (
      <Card>
        <EmptyState
          icon={<Wand2 className="size-6" />}
          title={t('stylePage.review.emptyTitle')}
          description={state.confirmedCount ? t('stylePage.review.emptyBody', { n: state.confirmedCount }) : t('stylePage.review.needPosts')}
          action={
            state.confirmedCount ? (
              <Button variant="ai" onClick={() => void analyze()}>
                <Sparkles className="size-4" aria-hidden />
                {t('stylePage.review.analyze')}
              </Button>
            ) : (
              <Button onClick={onUploadMore}>
                <Upload className="size-4" aria-hidden />
                {t('stylePage.review.goUpload')}
              </Button>
            )
          }
        />
      </Card>
    );

  return (
    <div className="flex flex-col gap-6">
      <Warnings warnings={state.warnings} min={state.minScreenshots} onUploadMore={onUploadMore} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t('stylePage.review.basedOn', { n: formatNumber(profile.screenshotCount, lang) })}
          {profile.analyzedAt && ` · ${formatDate(profile.analyzedAt, lang)}`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!state.confirmedCount} onClick={() => void analyze()}>
            <RefreshCw className="size-4" aria-hidden />
            {t('stylePage.review.rerun')}
          </Button>
          <Button onClick={onCompare}>
            <Sparkles className="size-4" aria-hidden />
            {t('stylePage.review.toCompare')}
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{t('stylePage.review.lockHelp')}</p>
      <div className="grid gap-4 xl:grid-cols-2">
        {GROUPS.map((g) => (
          <GroupCard key={g} group={g} field={profile.fields[g] as StyleField} />
        ))}
      </div>
    </div>
  );
}

function Warnings({ warnings, min, onUploadMore }: { warnings: StyleWarning[]; min: number; onUploadMore: () => void }) {
  const { t } = useTranslation();
  if (!warnings.length) return null;
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border border-border bg-warning-soft p-4 text-on-warning-soft">
      {warnings.map((w) => (
        <p key={w} className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t(`stylePage.warnings.${w}`, { min })}
        </p>
      ))}
      {warnings.includes('few_screenshots') && (
        <Button variant="secondary" size="sm" className="self-start" onClick={onUploadMore}>
          {t('stylePage.review.addPosts')}
        </Button>
      )}
    </div>
  );
}

function Confidence({ field }: { field: StyleField }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (field.source === 'not_analyzed' || field.confidence == null) return <Badge tone="neutral">{t('stylePage.source.not_analyzed')}</Badge>;
  if (field.source === 'owner') return <Badge tone="primary">{t('stylePage.source.owner')}</Badge>;
  const c = field.confidence;
  const level = c >= 0.75 ? 'high' : c >= 0.5 ? 'medium' : 'low';
  const tone = level === 'high' ? 'success' : level === 'medium' ? 'info' : 'warning';
  return (
    <Badge tone={tone} title={t(`stylePage.source.${field.source}`)}>
      {t(`stylePage.confidence.${level}`)} <bdi className="tabular">{formatPercent(c, lang)}</bdi>
    </Badge>
  );
}

function GroupCard({ group, field }: { group: StyleGroup; field: StyleField }) {
  const { t } = useTranslation();
  const setStyle = useSetStyle();
  const brand = useBrandKit();
  const [draft, setDraft] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const editing = draft !== null;
  const value = field.value;

  const run = async (change: Parameters<typeof api.style.update>[0], done: string) => {
    setBusy(true);
    try {
      setStyle(await api.style.update(change));
      setDraft(null);
      toast({ tone: 'success', title: done });
    } catch (e) {
      toast({ tone: 'error', title: e instanceof ApiError && e.code === 'validation' ? t('stylePage.errors.invalidValue') : errorText(e, t('stylePage.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };
  const startEdit = () => {
    if (!brand.data) return;
    const colors = [brand.data.colors.primary, brand.data.colors.secondary, brand.data.colors.accent];
    setDraft(structuredClone(value ?? blank(group, colors)));
  };

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-foreground">{t(`stylePage.groups.${group}.title`)}</h3>
          <p className="text-sm text-muted-foreground">{t(`stylePage.groups.${group}.help`)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {field.locked && (
            <Badge tone="primary" icon={<Lock className="size-3.5" aria-hidden />}>
              {t('stylePage.review.locked')}
            </Badge>
          )}
          <Confidence field={field} />
        </div>
      </div>

      {editing ? (
        <Editor group={group} value={draft} onChange={setDraft} />
      ) : value == null ? (
        <p className="text-sm text-muted-foreground">{field.measured?.band ? t('stylePage.review.onlyBand') : t('stylePage.review.notAnalyzedBody')}</p>
      ) : (
        <Summary group={group} value={value} />
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        {editing ? (
          <>
            <Button size="sm" loading={busy} onClick={() => void run({ edits: { [group]: draft } }, t('stylePage.review.savedLocked'))}>
              {t('stylePage.review.saveLock')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
              {t('common.cancel')}
            </Button>
          </>
        ) : (
          <>
            {value != null && !field.locked && (
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void run({ confirm: [group] }, t('stylePage.review.confirmedLocked'))}>
                <CheckCircle2 className="size-4" aria-hidden />
                {t('stylePage.review.confirm')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={startEdit}>
              <Pencil className="size-4" aria-hidden />
              {value == null ? t('stylePage.review.fillIn') : t('stylePage.review.edit')}
            </Button>
            {field.locked && (
              <Button size="sm" variant="ghost" loading={busy} onClick={() => void run({ unlock: [group] }, t('stylePage.review.unlocked'))}>
                <LockOpen className="size-4" aria-hidden />
                {t('stylePage.review.unlock')}
              </Button>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

// ---------- read-only summaries ----------

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-border py-1.5 text-sm last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground">{children}</dd>
    </div>
  );
}

export function Swatch({ hex, className }: { hex: string; className?: string }) {
  return <BrandSurface colors={{ primary: hex }} className={cn('size-8 shrink-0 rounded-md border border-border', className)} style={{ background: 'var(--brand-primary)' }} aria-hidden />;
}

function Summary({ group, value }: { group: StyleGroup; value: NonNullable<StyleField['value']> }) {
  const { t } = useTranslation();
  const lang = useLang();
  const label = (key: string, v: string) => t(`stylePage.values.${key}.${v}`);

  if (group === 'palette') {
    const p = value as StyleValues['palette'];
    return (
      <ul className="flex flex-wrap gap-3">
        {p.colors.map((c) => (
          <li key={c.hex} className="flex items-center gap-2">
            <Swatch hex={c.hex} />
            <span className="text-sm">
              <bdi className="font-mono">{c.hex}</bdi> <span className="tabular text-muted-foreground">{formatPercent(c.ratio, lang)}</span>
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (group === 'format') return <p className="text-lg font-semibold text-foreground"><bdi>{value === 'other' ? t('stylePage.values.format.other') : String(value)}</bdi></p>;
  if (group === 'nearestFont')
    return (
      <p className="text-xl text-foreground" style={{ fontFamily: fontVar(String(value)) }}>
        {t('stylePage.review.fontSample')} <span className="text-sm text-muted-foreground">(<bdi>{String(value)}</bdi>)</span>
      </p>
    );
  if (group === 'layout') {
    const l = value as StyleValues['layout'];
    return (
      <dl>
        {Object.keys(ENUMS.layout).map((k) => (
          <Row key={k} label={t(`stylePage.fields.${k}`)}>{label(k, l[k as keyof typeof ENUMS.layout])}</Row>
        ))}
        <Row label={t('stylePage.fields.band')}>
          {l.band.present ? (
            <span className="flex items-center gap-2">
              {l.band.color && <Swatch hex={l.band.color} className="size-5" />}
              {t(`stylePage.values.band.${l.band.position ?? 'bottom'}`)}
            </span>
          ) : (
            t('stylePage.values.band.none')
          )}
        </Row>
      </dl>
    );
  }
  if (group === 'photoStyle') {
    const p = value as StyleValues['photoStyle'];
    return (
      <dl>
        {Object.keys(ENUMS.photoStyle).map((k) => (
          <Row key={k} label={t(`stylePage.fields.${k}`)}>{label(k, p[k as keyof typeof ENUMS.photoStyle])}</Row>
        ))}
        <Row label={t('stylePage.fields.mood')}>{p.mood.map((m) => label('mood', m)).join('، ')}</Row>
      </dl>
    );
  }
  const w = value as StyleValues['writingStyle'];
  return (
    <div className="flex flex-col gap-3">
      <dl>
        {Object.keys(ENUMS.writingStyle).map((k) => (
          <Row key={k} label={t(`stylePage.fields.${k}`)}>{label(k, w[k as keyof typeof ENUMS.writingStyle])}</Row>
        ))}
      </dl>
      {w.example_phrasings.length > 0 && (
        <div>
          <p className="mb-1 text-sm text-muted-foreground">{t('stylePage.fields.example_phrasings')}</p>
          <ul className="flex flex-wrap gap-2">
            {w.example_phrasings.map((p) => (
              <li key={p} dir="auto" className="rounded-full bg-surface-2 px-3 py-1 text-sm text-foreground">
                {p}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---------- editors ----------

function EnumSelect({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const values = (ENUMS.layout as Record<string, readonly string[]>)[name] ?? (ENUMS.photoStyle as Record<string, readonly string[]>)[name] ?? (ENUMS.writingStyle as Record<string, readonly string[]>)[name] ?? [];
  return (
    <Field label={t(`stylePage.fields.${name}`)}>
      {(a) => <Select {...a} value={value} onValueChange={onChange} options={values.map((v) => ({ value: v, label: t(`stylePage.values.${name}.${v}`) }))} />}
    </Field>
  );
}

function Editor({ group, value, onChange }: { group: StyleGroup; value: unknown; onChange: (v: unknown) => void }) {
  const { t } = useTranslation();
  if (group === 'format')
    return <ChoiceGroup legend={t('stylePage.groups.format.title')} hideLegend options={FORMATS.map((f) => ({ value: f, label: f === 'other' ? t('stylePage.values.format.other') : f }))} value={String(value)} onChange={onChange} />;
  if (group === 'nearestFont')
    return <ChoiceGroup legend={t('stylePage.groups.nearestFont.title')} hideLegend options={FONTS.map((f) => ({ value: f, label: f }))} value={String(value)} onChange={onChange} />;
  if (group === 'palette') return <PaletteEditor value={value as StyleValues['palette']} onChange={onChange} />;

  const d = value as Draft;
  const set = (k: string, v: unknown) => onChange({ ...d, [k]: v });
  const keys = Object.keys(ENUMS[group as keyof typeof ENUMS]);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {keys.map((k) => (
          <EnumSelect key={k} name={k} value={String(d[k])} onChange={(v) => set(k, v)} />
        ))}
      </div>
      {group === 'layout' && <HexField label={t('stylePage.fields.text_color')} value={(d.text_color as string | null) ?? ''} onChange={(v) => set('text_color', v || null)} optional />}
      {group === 'photoStyle' && (
        <>
          <ChoiceGroup
            multiple
            legend={t('stylePage.fields.mood')}
            help={t('stylePage.review.moodHelp')}
            options={MOODS.map((m) => ({ value: m, label: t(`stylePage.values.mood.${m}`) }))}
            value={d.mood as string[]}
            onChange={(v) => v.length >= 1 && v.length <= 3 && set('mood', v)}
          />
          <Field label={t('stylePage.fields.description')} help={t('stylePage.review.descriptionHelp')}>
            {(a) => <Textarea {...a} dir="ltr" rows={2} maxLength={240} value={String(d.description ?? '')} onChange={(e) => set('description', e.target.value)} />}
          </Field>
        </>
      )}
      {group === 'writingStyle' && <PhrasesEditor value={d.example_phrasings as string[]} onChange={(v) => set('example_phrasings', v)} />}
    </div>
  );
}

export function HexField({ label, value, onChange, optional }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const { t } = useTranslation();
  const bad = value !== '' && !HEX.test(value);
  return (
    <Field label={label} optional={optional} error={bad ? t('stylePage.errors.hex') : undefined}>
      {(a) => (
        <div className="flex items-center gap-2">
          <input type="color" value={HEX.test(value) ? value : undefined} onChange={(e) => onChange(e.target.value.toUpperCase())} aria-label={label} className="h-11 w-14 shrink-0 cursor-pointer rounded-md border border-border-strong bg-surface p-1" />
          <Input {...a} dir="ltr" maxLength={7} spellCheck={false} className="max-w-36 font-mono uppercase" value={value} onChange={(e) => onChange(e.target.value ? (e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`).toUpperCase() : '')} />
        </div>
      )}
    </Field>
  );
}

function PaletteEditor({ value, onChange }: { value: StyleValues['palette']; onChange: (v: unknown) => void }) {
  const { t } = useTranslation();
  const colors = value.colors;
  const put = (i: number, hex: string) => onChange({ ...value, colors: colors.map((c, j) => (j === i ? { ...c, hex } : c)) });
  return (
    <div className="flex flex-col gap-3">
      {colors.map((c, i) => (
        <div key={i} className="flex items-end gap-2">
          <HexField label={t('stylePage.review.colorN', { n: i + 1 })} value={c.hex} onChange={(v) => put(i, v)} />
          <Button variant="ghost" size="icon-sm" aria-label={t('stylePage.review.removeColor', { n: i + 1 })} disabled={colors.length <= 1} onClick={() => onChange({ ...value, colors: colors.filter((_, j) => j !== i) })}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      {colors.length < 6 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onChange({ ...value, colors: [...colors, { hex: colors[colors.length - 1].hex, ratio: 0.05 }] })}>
          <Plus className="size-4" aria-hidden />
          {t('stylePage.review.addColor')}
        </Button>
      )}
    </div>
  );
}

function PhrasesEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-foreground">{t('stylePage.fields.example_phrasings')}</legend>
      <p className="text-sm text-muted-foreground">{t('stylePage.review.phrasesHelp')}</p>
      {value.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input dir="auto" maxLength={60} value={p} aria-label={t('stylePage.review.phraseN', { n: i + 1 })} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))} />
          <Button variant="ghost" size="icon-sm" aria-label={t('stylePage.review.removePhrase', { n: i + 1 })} onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      {value.length < 5 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onChange([...value, ''])}>
          <Plus className="size-4" aria-hidden />
          {t('stylePage.review.addPhrase')}
        </Button>
      )}
    </fieldset>
  );
}

// ---------- step 3: compare ----------

export function CompareView({ state, onAdjust, onUploadMore }: { state: StyleState; onAdjust: () => void; onUploadMore: () => void }) {
  const { t } = useTranslation();
  const setStyle = useSetStyle();
  const queryClient = useQueryClient();
  const [sample, setSample] = useState<StyleSample | null>(null);
  const [status, setStatus] = useState<'idle' | 'making' | 'failed' | 'no_credits'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const old = state.screenshots.filter((s) => s.status === 'confirmed' && s.artworkUrl);

  if (!state.profile)
    return (
      <Card>
        <EmptyState icon={<Sparkles className="size-6" />} title={t('stylePage.compare.needProfileTitle')} description={t('stylePage.compare.needProfileBody')} action={<Button onClick={onAdjust}>{t('stylePage.compare.toReview')}</Button>} />
      </Card>
    );

  const make = async () => {
    setStatus('making');
    setError(null);
    try {
      setSample(await api.style.sample());
      setStatus('idle');
      void queryClient.invalidateQueries({ queryKey: ['credits'] });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'no_credits') setStatus('no_credits');
      else {
        setStatus('failed');
        setError(errorText(e, t('stylePage.compare.failed')));
      }
    }
  };

  const itsMe = async () => {
    const fields = state.profile!.fields;
    const open = GROUPS.filter((g) => fields[g].value != null && !fields[g].locked);
    setBusy(true);
    try {
      if (open.length) setStyle(await api.style.update({ confirm: open }));
      toast({ tone: 'success', title: t('stylePage.compare.lockedAll'), description: t('stylePage.compare.lockedAllBody') });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('stylePage.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <h3 className="font-semibold text-foreground">{t('stylePage.compare.oldTitle')}</h3>
          {old.length ? (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {old.map((s, i) => (
                <li key={s.id}>
                  <img src={s.artworkUrl!} alt={t('stylePage.posts.thumbAlt', { n: i + 1 })} className="aspect-square w-full rounded-md border border-border object-cover" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('stylePage.compare.noOld')}</p>
          )}
        </Card>
        <Card className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 font-semibold text-foreground">
            {t('stylePage.compare.newTitle')}
            <Badge tone="accent">{t('stylePage.compare.aiLabel')}</Badge>
          </h3>
          {status === 'making' ? (
            <AiProgress title={t('stylePage.compare.making')} stages={t('stylePage.compare.stages', { returnObjects: true }) as string[]} duration={9000} />
          ) : status === 'no_credits' ? (
            <NoCreditsState />
          ) : sample ? (
            <div className="flex flex-col gap-3">
              {sample.image?.url ? (
                <img src={sample.image.url} alt={sample.headline} className="w-full rounded-md border border-border" />
              ) : (
                <p className="rounded-md bg-surface-2 p-4 text-sm text-muted-foreground">{t('stylePage.compare.noImage')}</p>
              )}
              <p dir="auto" className="whitespace-pre-line text-foreground">
                {sample.caption}
              </p>
              <p className="text-xs text-muted-foreground">{t('stylePage.compare.sampleNote')}</p>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-muted-foreground">{t('stylePage.compare.intro')}</p>
              {status === 'failed' && error && (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
            </div>
          )}
          {status !== 'making' && status !== 'no_credits' && (
            <Button variant="ai" className="self-start" onClick={() => void make()}>
              <Sparkles className="size-4" aria-hidden />
              {sample ? t('stylePage.compare.again') : t('stylePage.compare.make')}
            </Button>
          )}
        </Card>
      </div>
      <Card className="flex flex-col gap-3">
        <p className="font-semibold text-foreground">{t('stylePage.compare.question')}</p>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} onClick={() => void itsMe()}>
            <ThumbsUp className="size-4" aria-hidden />
            {t('stylePage.compare.itsMe')}
          </Button>
          <Button variant="secondary" onClick={onAdjust}>
            <Pencil className="size-4" aria-hidden />
            {t('stylePage.compare.adjust')}
          </Button>
          <Button variant="ghost" onClick={onUploadMore}>
            <Upload className="size-4" aria-hidden />
            {t('stylePage.compare.different')}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">{t('stylePage.compare.itsMeHelp')}</p>
      </Card>
    </div>
  );
}

// ---------- versions ----------

export function VersionsView() {
  const { t } = useTranslation();
  const lang = useLang();
  const versions = useStyleVersions();
  const setStyle = useSetStyle();
  const [busy, setBusy] = useState<number | null>(null);
  const current = versions.data?.[0]?.version;

  if (versions.isLoading) return <SkeletonCard />;
  if (versions.isError) return <ErrorState onRetry={() => void versions.refetch()} />;
  if (!versions.data?.length)
    return (
      <Card>
        <EmptyState icon={<History className="size-6" />} title={t('stylePage.versions.emptyTitle')} description={t('stylePage.versions.emptyBody')} />
      </Card>
    );

  const restore = async (v: number) => {
    setBusy(v);
    try {
      setStyle(await api.style.restore(v));
      toast({ tone: 'success', title: t('stylePage.versions.restored', { v: formatNumber(v, lang) }) });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('stylePage.errors.generic')) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="p-0">
      <ul className="divide-y divide-border">
        {versions.data.map((v) => (
          <li key={v.version} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-medium text-foreground">
                {t('stylePage.versions.version', { v: formatNumber(v.version, lang) })} · {t(`stylePage.versions.change.${v.change ?? 'analysis'}`)}
              </p>
              <p className="text-sm text-muted-foreground">
                {formatDate(v.createdAt, lang, { dateStyle: 'medium', timeStyle: 'short' })}
                {v.screenshotCount != null && ` · ${t('stylePage.versions.posts', { n: formatNumber(v.screenshotCount, lang) })}`}
              </p>
            </div>
            {v.version === current ? (
              <Badge tone="success">{t('stylePage.versions.current')}</Badge>
            ) : (
              <Button variant="secondary" size="sm" loading={busy === v.version} onClick={() => void restore(v.version)}>
                {t('stylePage.versions.restore')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
