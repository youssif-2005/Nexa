import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';
import {
  CalendarCheck, Check, Clock, Copy, Download, Hash, ImageOff, Images, Package, PenLine, PlugZap, Plus, RefreshCw, Send, Sparkles, Wand2, Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatNumber, formatTime, type Lang } from '@/lib/format';
import { useBrandKit, useBusiness, useCredits, useFacebook, useImages, useProducts, useStyleDefaults, useTelegramConnected, useTopicIdeas } from '@/api/hooks';
import { contentCost, imageCost, type ContentPlatform, type GeneratedImage, type Product } from '@/api/types';
import { errorText } from '@/app/apiErrors';
import { Button } from '@/components/ui/Button';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { Input, Textarea } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { BrandLogo } from '@/features/onboarding/BrandLogo';
import { ImageThumb } from '@/features/images/ImageCard';
import { photoSrc } from '@/features/products/photo';
import { TOPIC_LIMIT, bestSlot, toDateValue, useComposer, variantText, whenDate, type WhenMode } from './composer';

export const useLang = () => useTranslation().i18n.language as Lang;

/** Where posts can really go out now. */
export function useChannels() {
  const telegram = useTelegramConnected();
  const facebook = useFacebook();
  return useMemo(() => {
    const ready: ContentPlatform[] = [...(telegram.data === true ? ['telegram' as const] : []), ...(facebook.data?.ready ? ['facebook' as const] : [])];
    return { ready, loading: telegram.isLoading || facebook.isLoading };
  }, [telegram.data, telegram.isLoading, facebook.data, facebook.isLoading]);
}

export const usableProduct = (p: Product) => p.photos.some((x) => x.cutoutStatus === 'ready' || x.useOriginal);

export interface ComposeState {
  imageId?: string;
  topic?: string;
  text?: string;
  productId?: string;
  /** YYYY-MM-DD: the day the owner clicked in a calendar. */
  date?: string;
}

/** Loads what the composer needs, and starts it from whatever sent the owner here (a picture, a product, a day). */
export function useComposePage() {
  useBrandKit();
  useBusiness();
  useStyleDefaults();
  useCredits();
  const products = useProducts();
  const location = useLocation();
  const navigate = useNavigate();
  const start = useComposer((s) => s.start);
  const given = location.state as ComposeState | null;

  useEffect(() => {
    if (!given || !Object.keys(given).length) return;
    const product = given.productId ? products.data?.find((p) => p.id === given.productId) : undefined;
    if (given.productId && products.isLoading) return;
    start({ imageId: given.imageId, topic: (given.topic ?? product?.name ?? '').slice(0, TOPIC_LIMIT), text: given.text ?? '', productId: product?.id, ...(given.date ? { when: 'custom' as const, date: given.date } : {}) });
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [given, products.data, products.isLoading, start, navigate, location.pathname, location.search]);

  // After "done", leaving the page clears the finished post, so coming back starts a new one.
  useEffect(
    () => () => {
      if (useComposer.getState().result) useComposer.getState().start();
    },
    [],
  );
}

/** "Start over", shown only when there is something to lose. */
export function StartOver({ className }: { className?: string }) {
  const { t } = useTranslation();
  const dirty = useComposer((s) => !!(s.topic.trim() || s.text.trim() || s.imageId));
  const start = useComposer((s) => s.start);
  if (!dirty) return null;
  const clear = () => {
    const { topic, productId, variants, variantId, text, offers, imageId, noImage, when, date, time } = useComposer.getState();
    start();
    toast({ tone: 'info', title: t('main.compose.cleared'), actionLabel: t('common.undo'), onAction: () => start({ topic, productId, variants, variantId, text, offers, imageId, noImage, when, date, time }) });
  };
  return (
    <Button variant="ghost" size="sm" className={className} onClick={clear}>
      <RefreshCw className="size-4" aria-hidden />
      {t('main.compose.startOver')}
    </Button>
  );
}

const chip = 'transition-ui min-h-11 rounded-full border border-border-strong bg-surface px-4 text-start text-foreground hover:bg-surface-2';

// ---------- 1. The idea ----------

export function IdeaField({ rows = 3, hideLabel, onSubmit, className }: { rows?: number; hideLabel?: boolean; onSubmit?: () => void; className?: string }) {
  const { t } = useTranslation();
  const topic = useComposer((s) => s.topic);
  const set = useComposer((s) => s.set);
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className={cn('text-sm font-medium text-foreground', hideLabel && 'sr-only')}>{t('main.compose.topic')}</span>
      <Textarea
        dir="auto"
        rows={rows}
        maxLength={TOPIC_LIMIT}
        placeholder={t('main.compose.topicPlaceholder')}
        value={topic}
        onChange={(e) => set({ topic: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
      />
    </label>
  );
}

export function IdeaChips({ limit = 4, onPick }: { limit?: number; onPick?: (idea: string) => void }) {
  const { t } = useTranslation();
  const ideas = useTopicIdeas();
  const set = useComposer((s) => s.set);
  if (!ideas.data?.length) return null;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('main.compose.ideas')}>
      {ideas.data.slice(0, limit).map((idea) => (
        <button
          key={idea}
          type="button"
          dir="auto"
          className={chip}
          onClick={() => {
            set({ topic: idea.slice(0, TOPIC_LIMIT) });
            onPick?.(idea);
          }}
        >
          {idea}
        </button>
      ))}
    </div>
  );
}

/** The owner's products as pictures: pick one and the post is about it (its real price, its real photo). */
export function ProductTiles({ size = 'md', onPick, allowNone = true }: { size?: 'sm' | 'md' | 'lg'; onPick?: (p?: Product) => void; allowNone?: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const products = useProducts();
  const productId = useComposer((s) => s.productId);
  const pick = useComposer((s) => s.pickProduct);
  if (products.isLoading) return <Skeleton className="h-28" />;
  const list = products.data ?? [];
  const width = { sm: 'w-24', md: 'w-32', lg: 'w-40' }[size];
  return (
    <div className="flex flex-wrap gap-3" role="group" aria-label={t('main.compose.product')}>
      {list.map((p) => {
        const on = p.id === productId;
        return (
          <button
            key={p.id}
            type="button"
            aria-pressed={on}
            onClick={() => {
              const next = on && allowNone ? undefined : p;
              pick(next);
              onPick?.(next);
            }}
            className={cn('transition-ui relative flex flex-col gap-1.5 rounded-lg border p-2 text-start', width, on ? 'border-primary bg-primary-soft ring-2 ring-primary' : 'border-border bg-surface hover:border-border-strong')}
          >
            <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-md bg-surface-2">
              {p.photos[0] ? <img src={photoSrc(p.photos[0])} alt="" className="size-full object-contain" /> : <Package className="size-6 text-muted-foreground" aria-hidden />}
            </span>
            <span dir="auto" className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
              {p.name}
            </span>
            {p.price != null && size !== 'sm' && <span className="tabular text-sm text-muted-foreground">{formatCurrency(p.price, lang)}</span>}
            {on && (
              <span className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-primary text-on-primary" aria-hidden>
                <Check className="size-4" />
              </span>
            )}
          </button>
        );
      })}
      <Link to="/app/products" className={cn('transition-ui flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border-strong p-2 text-center text-sm font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground', width)}>
        <Plus className="size-5" aria-hidden />
        {t(list.length ? 'main.compose.addProduct' : 'main.compose.addFirstProduct')}
      </Link>
    </div>
  );
}

// ---------- 2. The text ----------

export function WriteButton({ again, block, size, onDone }: { again?: boolean; block?: boolean; size?: 'sm' | 'md' | 'lg'; onDone?: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { topic, writing, write } = useComposer();
  const credits = useCredits();
  const left = credits.data ? credits.data.total - credits.data.used : 1;
  return (
    <Button
      variant={again ? 'secondary' : 'primary'}
      size={size}
      block={block}
      loading={writing === 'busy'}
      disabled={!topic.trim() || writing === 'busy' || left < contentCost.post}
      onClick={() => void write().then((ok) => ok && onDone?.())}
    >
      {again ? <RefreshCw className="size-4" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
      {writing === 'busy' ? t('main.compose.writing') : t(again ? 'main.compose.writeAgain' : 'main.compose.write', { cost: t('common.creditCost', { count: contentCost.post, n: formatNumber(contentCost.post, lang) }) })}
    </Button>
  );
}

export function WorkError({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-on-danger-soft">
      {text}
    </p>
  );
}

export function TextChoices({ layout = 'stack', onPick }: { layout?: 'stack' | 'row'; onPick?: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { variants, variantId, pickVariant, writing } = useComposer();
  if (writing === 'busy')
    return (
      <div className={cn('grid gap-3', layout === 'row' && 'md:grid-cols-3')} role="status" aria-label={t('main.compose.writing')}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );
  if (!variants.length) return null;
  return (
    <div className={cn('grid gap-3', layout === 'row' && 'md:grid-cols-3')} role="radiogroup" aria-label={t('main.compose.pickText')}>
      {variants.map((v, i) => {
        const on = v.id === variantId;
        return (
          <button
            key={v.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => {
              pickVariant(v);
              onPick?.();
            }}
            className={cn('transition-ui flex flex-col gap-1.5 rounded-lg border p-4 text-start', on ? 'border-primary bg-primary-soft ring-1 ring-primary' : 'border-border bg-surface hover:border-border-strong')}
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <span className={cn('grid size-5 place-items-center rounded-full border-2', on ? 'border-primary bg-primary text-on-primary' : 'border-border-strong')} aria-hidden>
                {on && <Check className="size-3" />}
              </span>
              {t('main.compose.option', { n: formatNumber(i + 1, lang) })}
            </span>
            <span dir="auto" className="line-clamp-4 whitespace-pre-line text-sm text-foreground">
              {v.text}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function TextBox({ rows = 7, label = true, className }: { rows?: number; label?: boolean; className?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { text, set, addHashtags } = useComposer();
  const [busy, setBusy] = useState(false);
  const tags = async () => {
    setBusy(true);
    try {
      await addHashtags();
    } catch (e) {
      toast({ tone: 'error', title: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label className="flex flex-col gap-1.5">
        <span className={cn('text-sm font-medium text-foreground', !label && 'sr-only')}>{t('main.compose.text')}</span>
        <Textarea dir="auto" rows={rows} value={text} placeholder={t('main.compose.textPlaceholder')} onChange={(e) => set({ text: e.target.value })} />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" className="-ms-2" loading={busy} disabled={!text.trim()} onClick={() => void tags()}>
          <Hash className="size-4" aria-hidden />
          {t('main.compose.hashtags')}
        </Button>
        <span className="tabular text-sm text-muted-foreground">{t('main.compose.chars', { n: formatNumber(text.length, lang) })}</span>
      </div>
    </div>
  );
}

// ---------- 3. The picture ----------

function PictureGrid({ list, cols, onPick }: { list: GeneratedImage[]; cols: string; onPick?: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const imageId = useComposer((s) => s.imageId);
  const set = useComposer((s) => s.set);
  return (
    <div className={cn('grid gap-2', cols)}>
      {list.map((img, i) => {
        const on = img.id === imageId;
        return (
          <button
            key={img.id}
            type="button"
            aria-pressed={on}
            aria-label={t('main.compose.picture', { n: formatNumber(i + 1, lang), about: img.overlay?.text || img.prompt })}
            onClick={() => {
              set({ imageId: on ? undefined : img.id, noImage: false });
              if (!on) onPick?.();
            }}
            className={cn('transition-ui relative overflow-hidden rounded-md border-2 bg-surface-2', on ? 'border-primary' : 'border-transparent hover:border-border-strong')}
          >
            <ImageThumb image={img} className="!aspect-[4/5] w-full" />
            {on && (
              <span className="absolute end-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-primary text-on-primary" aria-hidden>
                <Check className="size-4" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Three honest ways to a picture (free designs from the product photo, AI, or one already made), or none. */
export function ImageChoices({ cols = 'grid-cols-2 sm:grid-cols-4', onPick, showProducts = true }: { cols?: string; onPick?: () => void; showProducts?: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { productId, topic, offers, drawing, imageError, noImage, set, design, drawWithAi } = useComposer();
  const products = useProducts();
  const library = useImages();
  const credits = useCredits();
  const left = credits.data ? credits.data.total - credits.data.used : 0;
  const product = products.data?.find((p) => p.id === productId);
  const canDesign = !!product && usableProduct(product);
  const [all, setAll] = useState(false);
  const saved = (library.data ?? []).filter((x) => !offers.some((o) => o.id === x.id));
  const shown = all ? saved : saved.slice(0, 8);
  const busy = drawing === 'busy';

  return (
    <div className="flex flex-col gap-4">
      {showProducts && !product && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">{t('main.compose.pickProductForImage')}</p>
          <ProductTiles size="sm" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {product && (
          <Button loading={busy} disabled={!canDesign || busy} onClick={() => void design()}>
            <Wand2 className="size-4" aria-hidden />
            {t(offers.length ? 'main.compose.designAgain' : 'main.compose.design')}
          </Button>
        )}
        <Button variant="secondary" loading={busy && !product} disabled={busy || !topic.trim() || left < imageCost} onClick={() => void drawWithAi()}>
          <Sparkles className="size-4" aria-hidden />
          {t('main.compose.ai', { cost: t('common.creditCost', { count: imageCost, n: formatNumber(imageCost, lang) }) })}
        </Button>
        <Button
          variant="ghost"
          aria-pressed={noImage}
          onClick={() => {
            set({ noImage: !noImage, imageId: undefined });
            if (!noImage) onPick?.();
          }}
        >
          {noImage ? <Check className="size-4" aria-hidden /> : <ImageOff className="size-4" aria-hidden />}
          {t('main.compose.noImage')}
        </Button>
      </div>
      {product && !canDesign && (
        <p className="text-sm text-muted-foreground">
          {t('main.compose.productNoPhoto')}{' '}
          <Link to={`/app/products/${product.id}`} className="font-semibold text-primary underline underline-offset-2">
            {t('main.compose.addPhoto')}
          </Link>
        </p>
      )}
      <WorkError text={imageError} />
      {busy && (
        <div className={cn('grid gap-2', cols)} role="status" aria-label={t('main.compose.drawing')}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-[4/5]" />
          ))}
        </div>
      )}
      {!busy && offers.length > 0 && (
        <section className="flex flex-col gap-2" aria-label={t('main.compose.offers')}>
          <h3 className="text-sm font-semibold text-foreground">{t('main.compose.offers')}</h3>
          <PictureGrid list={offers} cols={cols} onPick={onPick} />
        </section>
      )}
      {saved.length > 0 && (
        <section className="flex flex-col gap-2" aria-label={t('main.compose.library')}>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Images className="size-4 text-muted-foreground" aria-hidden />
            {t('main.compose.library')}
          </h3>
          <PictureGrid list={shown} cols={cols} onPick={onPick} />
          {saved.length > shown.length && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(true)}>
              {t('main.compose.showAll', { n: formatNumber(saved.length, lang) })}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}

// ---------- 4. When ----------

export function useWhenLabel() {
  const { t } = useTranslation();
  const lang = useLang();
  return (at: Date | string) => {
    const d = new Date(at);
    return t('main.compose.at', { day: formatDate(d, lang, { weekday: 'long', day: 'numeric', month: 'long' }), time: formatTime(d, lang) });
  };
}

export function WhenChoices({ layout = 'stack', hideNow }: { layout?: 'stack' | 'row'; hideNow?: boolean }) {
  const { t } = useTranslation();
  const label = useWhenLabel();
  const { when, date, time, set } = useComposer();
  const options: { value: WhenMode; Icon: typeof Clock; title: string; body: string }[] = [
    { value: 'best', Icon: CalendarCheck, title: t('main.compose.whenBest'), body: label(bestSlot()) },
    ...(hideNow ? [] : [{ value: 'now' as const, Icon: Zap, title: t('main.compose.whenNow'), body: t('main.compose.whenNowBody') }]),
    { value: 'custom', Icon: Clock, title: t('main.compose.whenCustom'), body: t('main.compose.whenCustomBody') },
  ];
  const past = when === 'custom' && !!date && !(whenDate({ when, date, time }).getTime() > Date.now());
  return (
    <div className="flex flex-col gap-3">
      <div className={cn('grid gap-2', layout === 'row' && 'sm:grid-cols-3')} role="radiogroup" aria-label={t('main.compose.when')}>
        {options.map(({ value, Icon, title, body }) => {
          const on = when === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => set({ when: value, ...(value === 'custom' && !date ? { date: toDateValue(new Date(Date.now() + 86_400_000)) } : {}) })}
              className={cn('transition-ui flex items-center gap-3 rounded-lg border p-3 text-start', on ? 'border-primary bg-primary-soft ring-1 ring-primary' : 'border-border bg-surface hover:border-border-strong')}
            >
              <Icon className={cn('size-5 shrink-0', on ? 'text-on-primary-soft' : 'text-muted-foreground')} aria-hidden />
              <span className="min-w-0">
                <span className="block font-semibold text-foreground">{title}</span>
                <span className="block text-sm text-muted-foreground">{body}</span>
              </span>
            </button>
          );
        })}
      </div>
      {when === 'custom' && (
        <div className="flex flex-wrap gap-3">
          <label className="flex min-w-40 flex-1 flex-col gap-1.5 text-sm font-medium text-foreground">
            {t('main.compose.day')}
            <Input type="date" value={date} min={toDateValue(new Date())} aria-invalid={past || undefined} onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="flex min-w-32 flex-1 flex-col gap-1.5 text-sm font-medium text-foreground">
            {t('main.compose.hour')}
            <Input type="time" value={time} aria-invalid={past || undefined} onChange={(e) => set({ time: e.target.value })} />
          </label>
        </div>
      )}
      {past && (
        <p role="alert" className="text-sm text-danger">
          {t('main.compose.past')}
        </p>
      )}
    </div>
  );
}

// ---------- The post itself ----------

export function useChosenImage(): GeneratedImage | undefined {
  const { imageId, offers } = useComposer();
  const library = useImages();
  return imageId ? (offers.find((x) => x.id === imageId) ?? library.data?.find((x) => x.id === imageId)) : undefined;
}

/** How the post will look, growing as the owner works. */
export function PostPreview({ className, large }: { className?: string; large?: boolean }) {
  const { t } = useTranslation();
  const brand = useBrandKit();
  const image = useChosenImage();
  const { text, noImage, when, date, time } = useComposer();
  const label = useWhenLabel();
  const at = whenDate({ when, date, time });
  return (
    <figure className={cn('overflow-hidden rounded-xl border border-border bg-surface shadow-md', className)} aria-label={t('main.compose.preview')}>
      <div className="flex items-center gap-3 p-3">
        {brand.data && (
          <BrandSurface colors={brand.data.colors} className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-border" style={{ background: 'var(--brand-secondary)' }}>
            <BrandLogo logo={brand.data.logo_url} name={brand.data.brand_name} alt="" className="size-full" />
          </BrandSurface>
        )}
        <div className="min-w-0">
          <p dir="auto" className="truncate font-semibold text-foreground">
            {brand.data?.brand_name}
          </p>
          <p className="truncate text-sm text-muted-foreground">{when === 'now' ? t('main.compose.whenNow') : Number.isNaN(at.getTime()) ? '' : label(at)}</p>
        </div>
      </div>
      {image ? (
        <ImageThumb image={image} className={cn('!aspect-[4/5] w-full bg-surface-2', !large && 'max-h-96')} />
      ) : (
        !noImage && (
          <div className="grid aspect-[4/3] place-items-center border-y border-dashed border-border bg-surface-2 text-sm text-muted-foreground">
            <span className="flex flex-col items-center gap-2">
              <Images className="size-6" aria-hidden />
              {t('main.compose.imageHere')}
            </span>
          </div>
        )
      )}
      <figcaption dir="auto" className={cn('whitespace-pre-line break-words p-3 text-sm', text ? 'text-foreground' : 'text-muted-foreground', !large && 'line-clamp-[12]')}>
        {text || t('main.compose.textHere')}
      </figcaption>
    </figure>
  );
}

// ---------- Finish ----------

/** What the main button does now, and why it may be off. One place, so all versions agree. */
export function useFinish() {
  const { t } = useTranslation();
  const channels = useChannels();
  const { text, when, date, time, saving, finish } = useComposer();
  const at = whenDate({ when, date, time });
  const dateOk = at.getTime() > Date.now();
  const connected = channels.ready.length > 0;
  const blocked = !text.trim() ? t('main.compose.needText') : !dateOk ? t('main.compose.past') : undefined;
  const run = (mode: 'publish' | 'draft') =>
    void finish(mode, channels.ready).catch((e) => toast({ tone: 'error', title: errorText(e) }));
  return {
    connected,
    channels: channels.ready,
    loading: channels.loading,
    blocked,
    saving,
    label: t(when === 'now' ? 'main.compose.publishNow' : 'main.compose.schedule'),
    publish: () => run('publish'),
    draft: () => run('draft'),
  };
}

export function FinishButtons({ block, size = 'md', className }: { block?: boolean; size?: 'md' | 'lg'; className?: string }) {
  const { t } = useTranslation();
  const f = useFinish();
  if (f.loading) return <Skeleton className="h-11" />;
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {!f.connected && (
        <p className="flex items-start gap-2 rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">
          <PlugZap className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {t('main.compose.notConnected')}{' '}
            <Link to="/app/integrations" className="font-semibold underline underline-offset-2">
              {t('main.compose.connect')}
            </Link>
          </span>
        </p>
      )}
      <div className={cn('flex flex-wrap gap-2', block && 'flex-col')}>
        {f.connected && (
          <Button size={size} block={block} loading={f.saving} disabled={!!f.blocked || f.saving} onClick={f.publish}>
            <Send className="rtl-flip size-4" aria-hidden />
            {f.label}
          </Button>
        )}
        <Button size={size} block={block} variant={f.connected ? 'secondary' : 'primary'} loading={!f.connected && f.saving} disabled={!!f.blocked || f.saving} onClick={f.draft}>
          {t('main.compose.saveDraft')}
        </Button>
      </div>
      {f.blocked ? (
        <p className="text-sm text-muted-foreground">{f.blocked}</p>
      ) : (
        f.connected && <p className="text-sm text-muted-foreground">{t('main.compose.goesTo', { where: f.channels.map((p) => t(`platforms.${p}`)).join(t('main.compose.and')) })}</p>
      )}
    </div>
  );
}

export function DoneView({ className, children }: { className?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const label = useWhenLabel();
  const image = useChosenImage();
  const { result, text, start } = useComposer();
  const { ready } = useChannels();
  if (!result) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ tone: 'success', title: t('common.copied') });
    } catch {
      toast({ tone: 'error', title: t('states.actionFailed') });
    }
  };
  return (
    <section className={cn('mx-auto flex w-full max-w-md flex-col items-center gap-4 py-8 text-center', className)} aria-labelledby="done-title">
      <span className="grid size-16 place-items-center rounded-full bg-success-soft text-on-success-soft" aria-hidden>
        <Check className="size-8" />
      </span>
      <h2 id="done-title" tabIndex={-1} ref={(el) => el?.focus()} className="text-2xl font-bold text-foreground outline-none">
        {t(`main.compose.done.${result.kind}`)}
      </h2>
      <p className="text-muted-foreground">{result.kind === 'draft' ? t(ready.length ? 'main.compose.done.draftBody' : 'main.compose.done.draftNoChannel') : result.kind === 'now' ? t('main.compose.done.nowBody') : label(result.at)}</p>
      {children}
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => start()}>
          <PenLine className="size-4" aria-hidden />
          {t('main.compose.done.another')}
        </Button>
        <Button asChild variant="secondary">
          <Link to="/app/scheduler">{t('main.compose.done.posts')}</Link>
        </Button>
      </div>
      <div className="flex flex-wrap justify-center gap-1">
        <Button variant="ghost" size="sm" onClick={() => void copy()}>
          <Copy className="size-4" aria-hidden />
          {t('main.compose.done.copy')}
        </Button>
        {image?.url && (
          <Button asChild variant="ghost" size="sm">
            <a href={image.url} download>
              <Download className="size-4" aria-hidden />
              {t('main.compose.done.download')}
            </a>
          </Button>
        )}
      </div>
    </section>
  );
}

export { variantText };
