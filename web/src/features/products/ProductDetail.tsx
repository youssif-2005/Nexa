import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Camera, Crop, Eraser, Loader2, Paintbrush, PenSquare, RefreshCw, Save, Trash2, Upload, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatPercent } from '@/lib/format';
import { api } from '@/api/client';
import { useProduct } from '@/api/hooks';
import type { CutoutStroke, Product, ProductAngle, ProductPhoto } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Checkbox';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Select } from '@/components/ui/Select';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { errorText } from '@/features/style/shared';
import { useNewPost } from '@/features/compose/useNewPost';
import { PrivacyNote } from './ProductsPage';
import { ProductForm, toDraft, toInput, type ProductDraft } from './ProductForm';
import { ANGLES, MAX_PHOTOS, checker } from './photo';

export function ProductDetail() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const product = useProduct(id);
  const newPost = useNewPost();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={product.data?.name ?? t('products.title')}
        description={t('products.detailHelp')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" asChild>
              <Link to="/app/products">
                <ArrowRight className="rtl-flip size-4" aria-hidden />
                {t('products.back')}
              </Link>
            </Button>
            {product.data && (
              <Button onClick={() => newPost({ productId: id, topic: product.data.name })}>
                <PenSquare className="size-4" aria-hidden />
                {t('main.newPostAbout')}
              </Button>
            )}
          </div>
        }
      />
      {product.isLoading ? (
        <SkeletonCard />
      ) : product.isError || !product.data ? (
        <ErrorState onRetry={() => void product.refetch()} />
      ) : (
        <>
          <PrivacyNote />
          <Photos product={product.data} />
          <Details product={product.data} />
        </>
      )}
    </div>
  );
}

function useRefresh(productId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['products', productId] });
    void queryClient.invalidateQueries({ queryKey: ['products'], exact: true });
  };
}

// ---------- product details ----------

function Details({ product }: { product: Product }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const refresh = useRefresh(product.id);
  const [draft, setDraft] = useState<ProductDraft>(() => toDraft(product));
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(toDraft(product)), [product]);
  const dirty = JSON.stringify(toInput(draft)) !== JSON.stringify(toInput(toDraft(product)));

  const save = async () => {
    setBusy(true);
    try {
      await api.products.update(product.id, toInput(draft));
      refresh();
      toast({ tone: 'success', title: t('products.saved') });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('products.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api.products.remove(product.id);
      refresh();
      navigate('/app/products');
      toast({
        tone: 'info',
        title: t('products.deleted', { name: product.name }),
        actionLabel: t('products.undo'),
        onAction: () => void api.products.restore(product.id).then(() => { refresh(); navigate(`/app/products/${product.id}`); }),
      });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('products.errors.generic')) });
    }
  };

  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-foreground">{t('products.detailsTitle')}</h2>
      <ProductForm value={draft} onChange={setDraft} />
      <div className="flex flex-wrap justify-between gap-2">
        <Button loading={busy} disabled={!dirty || !draft.name.trim()} onClick={() => void save()}>
          <Save className="size-4" aria-hidden />
          {t('products.save')}
        </Button>
        <Button variant="ghost" className="text-danger" onClick={() => void remove()}>
          <Trash2 className="size-4" aria-hidden />
          {t('products.delete')}
        </Button>
      </div>
    </Card>
  );
}

// ---------- photos ----------

function Photos({ product }: { product: Product }) {
  const { t } = useTranslation();
  const refresh = useRefresh(product.id);
  const [angle, setAngle] = useState<ProductAngle>('front');
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const full = product.photos.length >= MAX_PHOTOS;

  const upload = async (list: FileList | null) => {
    const files = Array.from(list ?? []).slice(0, MAX_PHOTOS - product.photos.length);
    if (!files.length) return;
    setUploading(true);
    for (const f of files) {
      try {
        await api.products.addPhoto(product.id, f, angle);
      } catch (e) {
        toast({ tone: 'error', title: errorText(e, t('products.errors.upload')) });
      }
    }
    setUploading(false);
    refresh();
  };

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t('products.photos.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('products.photos.help', { max: MAX_PHOTOS })}</p>
      </div>

      {!full && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-border-strong p-4">
          <Field label={t('products.photos.angleNext')} className="min-w-44">
            {(a) => <Select {...a} value={angle} onValueChange={(v) => setAngle(v as ProductAngle)} options={ANGLES.map((x) => ({ value: x, label: t(`products.angles.${x}`) }))} />}
          </Field>
          <Button loading={uploading} onClick={() => fileInput.current?.click()}>
            <Upload className="size-4" aria-hidden />
            {t('products.photos.upload')}
          </Button>
          <Button variant="secondary" disabled={uploading} onClick={() => cameraInput.current?.click()}>
            <Camera className="size-4" aria-hidden />
            {t('products.photos.camera')}
          </Button>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" tabIndex={-1} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
          <p className="basis-full text-sm text-muted-foreground">{t('products.photos.tips')}</p>
        </div>
      )}
      {full && <p className="text-sm text-muted-foreground">{t('products.photos.full', { max: MAX_PHOTOS })}</p>}

      {product.photos.length > 0 && (
        <ul className="grid gap-4 lg:grid-cols-2">
          {product.photos.map((p) => (
            <li key={p.id}>
              <PhotoCard photo={p} onChange={refresh} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PhotoCard({ photo, onChange }: { photo: ProductPhoto; onChange: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [view, setView] = useState<'after' | 'before'>('after');
  const [refining, setRefining] = useState(false);
  const [boxing, setBoxing] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = photo.cutoutStatus === 'ready' && photo.cutoutUrl;
  const showCutout = view === 'after' && ready;
  const lowConfidence = photo.cutoutFlags.includes('low_confidence');

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      onChange();
      if (done) toast({ tone: 'success', title: done });
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('products.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    act(async () => {
      await api.products.removePhoto(photo.id);
      toast({ tone: 'info', title: t('products.photos.deleted'), actionLabel: t('products.undo'), onAction: () => void api.products.restorePhoto(photo.id).then(onChange) });
    });

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="radiogroup" aria-label={t('products.photos.view')} className="inline-flex rounded-md border border-border p-0.5">
          {(['before', 'after'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              disabled={v === 'after' && !ready}
              onClick={() => setView(v)}
              className={cn('rounded-sm px-3 py-1 text-sm font-medium transition-ui disabled:text-disabled-foreground pointer-coarse:py-2', view === v ? 'bg-primary text-on-primary' : 'text-foreground hover:bg-surface-2')}
            >
              {t(`products.photos.${v}`)}
            </button>
          ))}
        </div>
        <CutoutBadge photo={photo} />
      </div>

      <div className="grid aspect-square place-items-center overflow-hidden rounded-md border border-border" style={showCutout ? checker : undefined}>
        {photo.cutoutStatus === 'pending' && view === 'after' ? (
          <div className="flex flex-col items-center gap-2 text-muted-foreground" role="status">
            <Loader2 className="size-6 animate-spin" aria-hidden />
            <span className="text-sm">{t('products.photos.cutting')}</span>
          </div>
        ) : (
          <img src={showCutout ? photo.cutoutUrl! : (photo.originalUrl ?? '')} alt={t(showCutout ? 'products.photos.cutoutAlt' : 'products.photos.originalAlt', { angle: t(`products.angles.${photo.angle}`) })} className="size-full object-contain" />
        )}
      </div>

      {photo.cutoutStatus === 'failed' && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-on-danger-soft">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('products.photos.failed')}
        </p>
      )}
      {ready && lowConfidence && !photo.useOriginal && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-on-warning-soft">{t('products.photos.lowConfidence')}</p>
      )}
      {photo.quality.tips.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" aria-label={t('products.photos.qualityTips')}>
          {photo.quality.tips.map((tip) => (
            <li key={tip} className="rounded-md bg-warning-soft px-3 py-2 text-on-warning-soft">
              {tip}
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('products.photos.angle')}>
          {(a) => <Select {...a} value={photo.angle} disabled={busy} onValueChange={(v) => void act(() => api.products.updatePhoto(photo.id, { angle: v as ProductAngle }))} options={ANGLES.map((x) => ({ value: x, label: t(`products.angles.${x}`) }))} />}
        </Field>
        <div className="flex items-end pb-2">
          <Switch label={t('products.photos.useOriginal')} checked={photo.useOriginal} disabled={busy} onCheckedChange={(v) => void act(() => api.products.updatePhoto(photo.id, { useOriginal: v }))} />
        </div>
      </div>
      {photo.light && (
        <p className="text-sm text-muted-foreground">
          {t('products.photos.light', { direction: t(`products.light.${photo.light.direction}`), temperature: t(`products.light.${photo.light.temperature}`) })}
          {photo.cutoutConfidence != null && ` · ${t('products.photos.confidence')} `}
          {photo.cutoutConfidence != null && <bdi className="tabular">{formatPercent(photo.cutoutConfidence, lang)}</bdi>}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {ready && (
          <Button size="sm" variant="secondary" onClick={() => setRefining(true)}>
            <Paintbrush className="size-4" aria-hidden />
            {t('products.photos.refine')}
          </Button>
        )}
        {photo.cutoutStatus !== 'pending' && photo.originalUrl && (
          <Button size="sm" variant="secondary" onClick={() => setBoxing(true)}>
            <Crop className="size-4" aria-hidden />
            {t('products.box.open')}
          </Button>
        )}
        {photo.cutoutStatus !== 'pending' && (
          <Button size="sm" variant="ghost" loading={busy} onClick={() => void act(() => api.products.recut(photo.id))}>
            <RefreshCw className="size-4" aria-hidden />
            {t('products.photos.recut')}
          </Button>
        )}
        <Button size="sm" variant="ghost" className="text-danger" disabled={busy} onClick={() => void remove()}>
          <Trash2 className="size-4" aria-hidden />
          {t('products.photos.delete')}
        </Button>
      </div>
      {refining && <RefineDialog photo={photo} onClose={() => setRefining(false)} onSaved={onChange} />}
      {boxing && <BoxDialog photo={photo} onClose={() => setBoxing(false)} onSaved={onChange} />}
    </div>
  );
}

function CutoutBadge({ photo }: { photo: ProductPhoto }) {
  const { t } = useTranslation();
  if (photo.useOriginal) return <Badge tone="neutral">{t('products.photos.usingOriginal')}</Badge>;
  if (photo.cutoutStatus === 'pending') return <Badge tone="info">{t('products.photos.statusPending')}</Badge>;
  if (photo.cutoutStatus === 'failed') return <Badge tone="danger">{t('products.photos.statusFailed')}</Badge>;
  if (photo.cutoutFlags.includes('low_confidence')) return <Badge tone="warning">{t('products.photos.statusCheck')}</Badge>;
  return (
    <Badge tone="success" icon={<Wand2 className="size-3.5" aria-hidden />}>
      {t('products.photos.statusReady')}
    </Badge>
  );
}

// ---------- a box around the product: the cutout runs again looking only inside it ----------

function BoxDialog({ photo, onClose, onSaved }: { photo: ProductPhoto; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const surface = useRef<HTMLDivElement>(null);
  const start = useRef<[number, number] | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const point = (e: React.PointerEvent): [number, number] => {
    const r = surface.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = point(e);
    setBox(null);
  };
  const move = (e: React.PointerEvent) => {
    if (!start.current) return;
    const [x0, y0] = start.current;
    const [x1, y1] = point(e);
    setBox({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
  };
  const up = () => {
    start.current = null;
  };
  const ok = !!box && box.w > 0.05 && box.h > 0.05;
  const apply = async () => {
    if (!box || !ok) return;
    setBusy(true);
    try {
      await api.products.recut(photo.id, box);
      onSaved();
      toast({ tone: 'success', title: t('products.box.started') });
      onClose();
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('products.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('products.box.title')}
      description={t('products.box.help')}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} disabled={!ok} onClick={() => void apply()}>
            {t('products.box.apply')}
          </Button>
        </>
      }
    >
      <div
        ref={surface}
        dir="ltr"
        className="relative mx-auto w-full max-w-md cursor-crosshair touch-none select-none overflow-hidden rounded-md border border-border"
        style={{ aspectRatio: String(photo.width / photo.height) }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="application"
        aria-label={t('products.box.canvas')}
      >
        <img src={photo.originalUrl!} alt="" className="pointer-events-none absolute inset-0 size-full" draggable={false} />
        {box && (
          <div
            className="pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/10"
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
          />
        )}
      </div>
    </Dialog>
  );
}

// ---------- manual refine: edge sliders and an erase/restore brush ----------

function RefineDialog({ photo, onClose, onSaved }: { photo: ProductPhoto; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [feather, setFeather] = useState(photo.refine.feather);
  const [shrink, setShrink] = useState(photo.refine.shrink);
  const [mode, setMode] = useState<CutoutStroke['mode']>('erase');
  const [size, setSize] = useState(0.03);
  const [strokes, setStrokes] = useState<CutoutStroke[]>([]);
  const [busy, setBusy] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  const current = useRef<CutoutStroke | null>(null);
  const [, redraw] = useState(0);

  const point = (e: React.PointerEvent): [number, number] => {
    const r = surface.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const down = (e: React.PointerEvent) => {
    if (strokes.length >= 50) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    current.current = { mode, radius: size, points: [point(e)] };
    redraw((n) => n + 1);
  };
  const move = (e: React.PointerEvent) => {
    const s = current.current;
    if (!s || s.points.length >= 500) return;
    const p = point(e);
    const last = s.points[s.points.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.004) return;
    s.points.push(p);
    redraw((n) => n + 1);
  };
  const up = () => {
    const done = current.current;
    current.current = null;
    if (done) setStrokes((list) => [...list, done]);
  };

  const apply = async () => {
    setBusy(true);
    try {
      await api.products.refine(photo.id, { feather, shrink, strokes });
      onSaved();
      toast({ tone: 'success', title: t('products.refine.saved') });
      onClose();
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('products.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };

  const all = current.current ? [...strokes, current.current] : strokes;
  const aspect = photo.width / photo.height;
  const longer = Math.max(photo.width, photo.height);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('products.refine.title')}
      description={t('products.refine.help')}
      className="max-w-3xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={() => void apply()}>
            {t('products.refine.apply')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
        <div
          ref={surface}
          dir="ltr"
          className="relative mx-auto w-full max-w-md touch-none select-none overflow-hidden rounded-md border border-border"
          style={{ ...checker, aspectRatio: String(aspect) }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          role="application"
          aria-label={t('products.refine.canvas')}
        >
          <img src={photo.cutoutUrl!} alt="" className="pointer-events-none absolute inset-0 size-full" draggable={false} />
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${photo.width} ${photo.height}`} preserveAspectRatio="none" aria-hidden>
            {all.map((s, i) => (
              <polyline
                key={i}
                points={s.points.map(([x, y]) => `${x * photo.width},${y * photo.height}`).join(' ')}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={s.radius * longer * 2}
                className={s.mode === 'erase' ? 'stroke-danger' : 'stroke-success'}
                strokeOpacity={0.45}
              />
            ))}
          </svg>
        </div>
        <div className="flex flex-col gap-4">
          <div role="radiogroup" aria-label={t('products.refine.brush')} className="grid grid-cols-2 gap-2">
            {(['erase', 'restore'] as const).map((m) => (
              <Button key={m} size="sm" variant={mode === m ? 'primary' : 'secondary'} role="radio" aria-checked={mode === m} onClick={() => setMode(m)}>
                {m === 'erase' ? <Eraser className="size-4" aria-hidden /> : <Paintbrush className="size-4" aria-hidden />}
                {t(`products.refine.${m}`)}
              </Button>
            ))}
          </div>
          <Range label={t('products.refine.size')} min={0.01} max={0.08} step={0.005} value={size} onChange={setSize} />
          <Range label={t('products.refine.feather')} help={t('products.refine.featherHelp')} min={0} max={4} step={0.2} value={feather} onChange={setFeather} />
          <Range label={t('products.refine.shrink')} help={t('products.refine.shrinkHelp')} min={-4} max={4} step={1} value={shrink} onChange={setShrink} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={!strokes.length} onClick={() => setStrokes((l) => l.slice(0, -1))}>
              {t('products.refine.undoStroke')}
            </Button>
            <Button size="sm" variant="ghost" disabled={!strokes.length} onClick={() => setStrokes([])}>
              {t('products.refine.clear')}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{t('products.refine.note')}</p>
        </div>
      </div>
    </Dialog>
  );
}

function Range({ label, help, min, max, step, value, onChange }: { label: string; help?: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <Field label={label} help={help}>
      {(a) => <input {...a} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-11 w-full accent-primary" />}
    </Field>
  );
}
