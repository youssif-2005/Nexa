import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CheckCircle2, ImagePlus, Images, Lock, ScanText, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys, useBrandKit, useStyle } from '@/api/hooks';
import type { StyleScreenshot, StyleState } from '@/api/types';
import { errorText, useSetStyle } from './shared';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Textarea } from '@/components/ui/Input';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { BrandLogo } from '@/features/onboarding/BrandLogo';
import { TemplatesView } from './StyleTemplates';
import { CropEditor, CropPreview, boxDot, defaultBoxes, defaultProductBox, type BoxKind, type Boxes } from './CropEditor';
import { CompareView, ReviewView, VersionsView } from './StyleReview';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_MB = 8;
const LOGO_MAX_MB = 2;

const TABS = ['posts', 'review', 'templates', 'compare', 'versions'] as const;
type Tab = (typeof TABS)[number];

export function StylePage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const style = useStyle();
  const tab: Tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'posts';
  const go = (next: Tab) => setParams(next === 'posts' ? {} : { tab: next }, { replace: true });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('stylePage.title')}
        description={t('stylePage.description')}
        action={
          <Button variant="ghost" asChild>
            <Link to="/app/brand">
              <ArrowRight className="rtl-flip size-4" aria-hidden />
              {t('stylePage.backToBrand')}
            </Link>
          </Button>
        }
      />
      {style.isLoading ? (
        <SkeletonCard />
      ) : style.isError || !style.data ? (
        <ErrorState onRetry={() => void style.refetch()} />
      ) : (
        <Tabs value={tab} onValueChange={(v) => go(v as Tab)}>
          <TabsList>
            {TABS.map((id) => (
              <TabsTrigger key={id} value={id} disabled={id !== 'posts' && id !== 'versions' && !style.data.profile && id === 'compare'}>
                {t(`stylePage.tabs.${id}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="posts" className="mt-6">
            <PostsView state={style.data} onNext={() => go('review')} />
          </TabsContent>
          <TabsContent value="review" className="mt-6">
            <ReviewView state={style.data} onUploadMore={() => go('posts')} onCompare={() => go('compare')} />
          </TabsContent>
          <TabsContent value="templates" className="mt-6">
            <TemplatesView state={style.data} onUploadMore={() => go('posts')} />
          </TabsContent>
          <TabsContent value="compare" className="mt-6">
            <CompareView state={style.data} onAdjust={() => go('review')} onUploadMore={() => go('posts')} />
          </TabsContent>
          <TabsContent value="versions" className="mt-6">
            <VersionsView />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ---------- step 1: upload and crop ----------

function PostsView({ state, onNext }: { state: StyleState; onNext: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const setStyle = useSetStyle();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const shots = state.screenshots;
  const current = shots.find((s) => s.id === editing);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['style'] });

  if (current) return <ShotEditor shot={current} onDone={() => { setEditing(null); refresh(); }} />;

  const remove = async (id: string) => {
    try {
      await api.style.remove(id);
      setStyle({ ...state, screenshots: shots.filter((s) => s.id !== id), confirmedCount: shots.filter((s) => s.id !== id && s.status === 'confirmed').length });
      refresh();
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('stylePage.errors.generic')) });
    }
  };

  const ready = state.confirmedCount;
  return (
    <div className="flex flex-col gap-6">
      <div role="note" className="flex items-start gap-3 rounded-lg border border-border bg-info-soft p-4 text-on-info-soft">
        <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
        <p>{t('stylePage.privacy')}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Uploader state={state} onUploaded={(s) => { refresh(); setEditing(s.id); }} />
          {shots.length === 0 ? (
            <EmptyState icon={<Images className="size-6" />} title={t('stylePage.posts.emptyTitle')} description={t('stylePage.posts.emptyBody', { min: state.minScreenshots, max: state.maxScreenshots })} />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('stylePage.posts.list')}>
              {shots.map((s, i) => (
                <ShotCard key={s.id} shot={s} index={i + 1} onEdit={() => setEditing(s.id)} onRemove={() => void remove(s.id)} />
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <p className="font-semibold text-foreground">{t('stylePage.posts.progressTitle')}</p>
            <p className="text-sm text-muted-foreground">
              {t('stylePage.posts.progress', { done: formatNumber(ready, lang), min: formatNumber(state.minScreenshots, lang), max: formatNumber(state.maxScreenshots, lang) })}
            </p>
            {ready > 0 && ready < state.minScreenshots && (
              <p className="flex items-start gap-2 text-sm text-warning">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                {t('stylePage.warnings.few_screenshots', { min: state.minScreenshots })}
              </p>
            )}
            <Button disabled={ready === 0} onClick={onNext}>
              <Sparkles className="size-4" aria-hidden />
              {t('stylePage.posts.next')}
            </Button>
          </Card>
          <LogoCard />
        </div>
      </div>
    </div>
  );
}

function Uploader({ state, onUploaded }: { state: StyleState; onUploaded: (s: StyleScreenshot) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = state.maxScreenshots - state.screenshots.length;

  const accept = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setError(null);
    if (files.length > left) return setError(t('stylePage.upload.tooMany', { max: state.maxScreenshots }));
    if (files.some((f) => !TYPES.includes(f.type))) return setError(t('stylePage.upload.badType'));
    if (files.some((f) => f.size > MAX_MB * 1024 * 1024)) return setError(t('stylePage.upload.tooLarge', { size: MAX_MB }));
    setBusy(true);
    let first: StyleScreenshot | null = null;
    try {
      for (const f of files) {
        const s = await api.style.upload(f);
        first ??= s;
      }
    } catch (e) {
      setError(errorText(e, t('stylePage.errors.generic')));
    } finally {
      setBusy(false);
    }
    if (first) onUploaded(first);
  };

  return (
    <div
      className={cn('flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center', error ? 'border-danger bg-danger-soft' : 'border-border-strong bg-surface')}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (left > 0) void accept(e.dataTransfer.files);
      }}
    >
      <ImagePlus className="size-8 text-muted-foreground" aria-hidden />
      <div>
        <p className="font-semibold text-foreground">{t('stylePage.upload.title')}</p>
        <p className="text-sm text-muted-foreground">{t('stylePage.upload.hint', { size: MAX_MB, max: state.maxScreenshots })}</p>
      </div>
      <Button variant="secondary" loading={busy} disabled={left <= 0} onClick={() => input.current?.click()}>
        <Upload className="size-4" aria-hidden />
        {left > 0 ? t('stylePage.upload.button') : t('stylePage.upload.full', { max: state.maxScreenshots })}
      </Button>
      <input ref={input} type="file" multiple accept={TYPES.join(',')} className="sr-only" tabIndex={-1} onChange={(e) => void accept(e.target.files).finally(() => (e.target.value = ''))} />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function ShotCard({ shot, index, onEdit, onRemove }: { shot: StyleScreenshot; index: number; onEdit: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const thumb = shot.artworkUrl ?? shot.originalUrl;
  const tone = shot.status === 'confirmed' ? 'success' : 'warning';
  return (
    <li>
      <Card className="flex h-full flex-col gap-3 p-3">
        <div className="aspect-square overflow-hidden rounded-md bg-surface-2">{thumb && <img src={thumb} alt={t('stylePage.posts.thumbAlt', { n: index })} className="size-full object-cover" />}</div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-foreground">{t('stylePage.posts.item', { n: index })}</span>
          <Badge tone={tone} icon={shot.status === 'confirmed' ? <CheckCircle2 className="size-3.5" aria-hidden /> : undefined}>
            {t(`stylePage.posts.status.${shot.status}`)}
          </Badge>
        </div>
        <div className="mt-auto flex gap-2">
          <Button variant={shot.status === 'confirmed' ? 'secondary' : 'primary'} size="sm" className="flex-1" onClick={onEdit}>
            {shot.status === 'confirmed' ? t('stylePage.posts.edit') : t('stylePage.posts.continue')}
          </Button>
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label={t('stylePage.posts.remove', { n: index })}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            }
            title={t('stylePage.posts.removeTitle')}
            description={t('stylePage.posts.removeBody')}
            confirmLabel={t('stylePage.posts.removeConfirm')}
            onConfirm={onRemove}
          />
        </div>
      </Card>
    </li>
  );
}

/** Optional: the logo uploaded on its own (the avatar inside a screenshot is too small to rely on). */
function LogoCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const brand = useBrandKit();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const kit = brand.data;
  if (!kit) return null;
  const hasLogo = kit.logo_url.startsWith('/api/');

  const onFile = async (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)) return toast({ tone: 'error', title: t('stylePage.upload.badType') });
    if (file.size > LOGO_MAX_MB * 1024 * 1024) return toast({ tone: 'error', title: t('stylePage.upload.tooLarge', { size: LOGO_MAX_MB }) });
    setBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      const next = await api.brand.save({ ...kit, logo_url: dataUrl });
      queryClient.setQueryData(queryKeys.brand, next);
      toast({ tone: 'success', title: t('stylePage.logo.saved') });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('stylePage.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <BrandSurface colors={kit.colors} className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-border" style={{ background: 'var(--brand-secondary)' }}>
          <BrandLogo logo={kit.logo_url} name={kit.brand_name} alt={t('stylePage.logo.current')} className="size-full p-1.5" />
        </BrandSurface>
        <div>
          <p className="font-semibold text-foreground">
            {t('stylePage.logo.title')} <span className="text-sm font-normal text-muted-foreground">({t('common.optional')})</span>
          </p>
          <p className="text-sm text-muted-foreground">{t('stylePage.logo.help')}</p>
        </div>
      </div>
      <Button variant="secondary" size="sm" loading={busy} onClick={() => input.current?.click()}>
        <Upload className="size-4" aria-hidden />
        {hasLogo ? t('stylePage.logo.replace') : t('stylePage.logo.upload')}
      </Button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" tabIndex={-1} onChange={(e) => void onFile(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
    </Card>
  );
}

// ---------- one screenshot: two boxes, then the caption ----------

function ShotEditor({ shot, onDone }: { shot: StyleScreenshot; onDone: () => void }) {
  const { t } = useTranslation();
  const canCrop = !!shot.originalUrl;
  const [phase, setPhase] = useState<'boxes' | 'caption'>(canCrop && shot.status === 'uploaded' ? 'boxes' : 'caption');
  const [current, setCurrent] = useState(shot);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-foreground">{phase === 'boxes' ? t('stylePage.crop.title') : t('stylePage.caption.title')}</h2>
        <Button variant="ghost" onClick={onDone}>
          {t('stylePage.crop.backToList')}
        </Button>
      </div>
      {phase === 'boxes' ? (
        <BoxesStep shot={current} onCropped={(s) => { setCurrent(s); setPhase('caption'); }} />
      ) : (
        <CaptionStep shot={current} canRecrop={canCrop} onRecrop={() => setPhase('boxes')} onDone={onDone} />
      )}
    </div>
  );
}

function BoxesStep({ shot, onCropped }: { shot: StyleScreenshot; onCropped: (s: StyleScreenshot) => void }) {
  const { t } = useTranslation();
  const [boxes, setBoxes] = useState<Boxes>(() => shot.rects ?? defaultBoxes(shot.width, shot.height));
  const [checked, setChecked] = useState<Record<BoxKind, boolean>>({ artwork: false, caption: false, product: false });
  const kinds = (['artwork', 'caption', 'product'] as BoxKind[]).filter((k) => boxes[k]);
  const allChecked = kinds.every((k) => checked[k]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const src = shot.originalUrl!;

  // Any change to a box means it has to be checked again (the default boxes are never trusted).
  const change = (next: Boxes) => {
    setChecked((c) => ({
      artwork: c.artwork && next.artwork === boxes.artwork,
      caption: c.caption && next.caption === boxes.caption,
      product: c.product && next.product === boxes.product,
    }));
    setBoxes(next);
    setError(null);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onCropped(await api.style.crop(shot.id, boxes.artwork, boxes.caption, boxes.product));
    } catch (e) {
      setError(errorText(e, t('stylePage.errors.generic')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="mx-auto w-full max-w-md">
        <CropEditor src={src} boxes={boxes} onChange={change} />
        <p id="crop-keys" className="mt-2 text-sm text-muted-foreground">
          {t('stylePage.crop.help')}
        </p>
      </div>
      <div className="flex flex-col gap-4">
        {kinds.map((kind) => (
          <Card key={kind} className="flex flex-col gap-3 p-4">
            <p className="flex items-center gap-2 font-semibold text-foreground">
              <span className={cn('size-3 rounded-full', boxDot(kind))} aria-hidden />
              {t(`stylePage.crop.${kind}`)}
            </p>
            <p className="text-sm text-muted-foreground">{t(`stylePage.crop.${kind}Help`)}</p>
            <CropPreview src={src} rect={boxes[kind]!} width={shot.width} height={shot.height} label={t('stylePage.crop.previewOf', { box: t(`stylePage.crop.${kind}`) })} />
            <Checkbox label={t(`stylePage.crop.${kind}Ok`)} checked={checked[kind]} onCheckedChange={(v) => setChecked((c) => ({ ...c, [kind]: v }))} />
            {kind === 'product' && (
              <Button variant="ghost" size="sm" onClick={() => change({ artwork: boxes.artwork, caption: boxes.caption })}>
                {t('stylePage.crop.removeProduct')}
              </Button>
            )}
          </Card>
        ))}
        {!boxes.product && (
          <Card className="flex flex-col gap-2 p-4">
            <p className="font-semibold text-foreground">{t('stylePage.crop.productOptional')}</p>
            <p className="text-sm text-muted-foreground">{t('stylePage.crop.productWhy')}</p>
            <Button variant="secondary" size="sm" onClick={() => change({ ...boxes, product: defaultProductBox(boxes.artwork) })}>
              {t('stylePage.crop.addProduct')}
            </Button>
          </Card>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button loading={busy} disabled={!allChecked} onClick={() => void save()}>
          <ScanText className="size-4" aria-hidden />
          {t('stylePage.crop.save')}
        </Button>
        {!allChecked && <p className="text-sm text-muted-foreground">{t('stylePage.crop.checkBoth')}</p>}
      </div>
    </div>
  );
}

function CaptionStep({ shot, canRecrop, onRecrop, onDone }: { shot: StyleScreenshot; canRecrop: boolean; onRecrop: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(shot.caption ?? shot.ocrText ?? '');
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [keep, setKeep] = useState(shot.keepOriginal);
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current || shot.caption != null || shot.ocrText != null) return;
    asked.current = true;
    setReading(true);
    api.style
      .ocr(shot.id)
      .then((r) => {
        setText((old) => old || r.text);
        setNote(r.aiUnavailable ? t('stylePage.caption.aiDown') : !r.readable ? t('stylePage.caption.unreadable') : t('stylePage.caption.checkIt'));
      })
      .catch((e) => setNote(errorText(e, t('stylePage.caption.aiDown'))))
      .finally(() => setReading(false));
  }, [shot, t]);

  const confirm = async () => {
    setBusy(true);
    try {
      await api.style.confirm(shot.id, text, keep);
      toast({ tone: 'success', title: t('stylePage.caption.confirmed'), description: keep ? undefined : t('stylePage.caption.originalDeleted') });
      onDone();
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('stylePage.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        {shot.artworkUrl && <img src={shot.artworkUrl} alt={t('stylePage.crop.artwork')} className="w-full rounded-md border border-border" />}
        {shot.captionImageUrl && <img src={shot.captionImageUrl} alt={t('stylePage.crop.caption')} className="w-full rounded-md border border-border" />}
        {canRecrop && (
          <Button variant="ghost" size="sm" className="self-start" onClick={onRecrop}>
            {t('stylePage.caption.recrop')}
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <Field label={t('stylePage.caption.label')} help={reading ? t('stylePage.caption.reading') : note ?? t('stylePage.caption.help')}>
          {(a) => <Textarea {...a} dir="auto" rows={8} maxLength={3000} value={text} disabled={reading} onChange={(e) => setText(e.target.value)} />}
        </Field>
        {shot.status !== 'confirmed' || shot.originalUrl ? (
          <Checkbox label={t('stylePage.caption.keepOriginal')} checked={keep} onCheckedChange={setKeep} />
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Lock className="size-4" aria-hidden />
            {t('stylePage.caption.originalGone')}
          </p>
        )}
        <Button loading={busy} disabled={reading} onClick={() => void confirm()}>
          <CheckCircle2 className="size-4" aria-hidden />
          {t('stylePage.caption.confirm')}
        </Button>
      </div>
    </div>
  );
}
