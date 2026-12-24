import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Coins, Download, Info, Package, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { ApiError, api } from '@/api/client';
import { queryKeys, useCredits, useProducts, useStyleDefaults } from '@/api/hooks';
import { productAdAiCost, type GeneratedImage, type ProductAdFormat, type ProductAdRequest, type ProductAdVariant } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Checkbox';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { AiFailedState, EmptyState, NoCreditsState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useLang } from '@/features/analyst/AnalysisView';
import { ImageSkeleton } from './ImageCard';

type Path = 'quick' | 'template' | 'ai_same' | 'ai_scene';
type Status = 'idle' | 'generating' | 'ready' | 'failed' | 'no_credits';
const FORMATS: ProductAdFormat[] = ['1:1', '4:5', '9:16'];
const aspect: Record<ProductAdFormat, string> = { '1:1': 'aspect-square', '4:5': 'aspect-[4/5]', '9:16': 'aspect-[9/16]' };

/** Ads with the owner's real product photo: free code designs (always 4) or AI pictures (1 to 4, priced). */
export function ProductAdStudio() {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const products = useProducts();
  const defaults = useStyleDefaults();
  const credits = useCredits();
  const usable = useMemo(() => (products.data ?? []).filter((p) => p.photos.some((ph) => ph.cutoutStatus === 'ready' || ph.useOriginal)), [products.data]);

  const [productId, setProductId] = useState('');
  const [path, setPath] = useState<Path>('quick');
  const [format, setFormat] = useState<ProductAdFormat>('4:5');
  const [count, setCount] = useState(1);
  const [closeness, setCloseness] = useState<ProductAdRequest['closeness']>('balanced');
  const [look, setLook] = useState<ProductAdRequest['look']>('studio');
  const [redraw, setRedraw] = useState(false);
  const [logo, setLogo] = useState(false);
  const [text, setText] = useState<ProductAdRequest['text']>({ headline: true, price: false, tagline: false, cta: false });
  const [learned, setLearned] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [failReason, setFailReason] = useState<string>();
  const [results, setResults] = useState<ProductAdVariant[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    if (!productId && usable[0]) setProductId(usable[0].id);
  }, [usable, productId]);
  // Format and the button text start from what was learned from the owner's posts (once).
  useEffect(() => {
    const d = defaults.data?.image;
    if (!d) return;
    if (d.format) setFormat(d.format);
    if (d.cta) setText((x) => ({ ...x, ctaText: x.ctaText ?? d.cta }));
    setLearned(defaults.data?.learned ?? []);
  }, [defaults.data]);

  const product = usable.find((p) => p.id === productId);
  const ai = path === 'ai_same' || path === 'ai_scene';
  const cost = ai ? count * productAdAiCost : 0;
  const creditsLeft = credits.data ? credits.data.total - credits.data.used : undefined;
  const notEnough = ai && creditsLeft !== undefined && creditsLeft < cost;
  const shown = ai ? count : 4;
  const setT = <K extends keyof ProductAdRequest['text']>(k: K, v: ProductAdRequest['text'][K]) => setText((x) => ({ ...x, [k]: v }));
  const fromPosts = (key: string) => (learned.includes(key) ? <Badge tone="info">{t('images.productAd.learned')}</Badge> : null);

  const run = async (n = count, append = false, e?: FormEvent) => {
    e?.preventDefault();
    if (!product) return;
    setStatus('generating');
    if (!append) setResults([]);
    try {
      const body: ProductAdRequest = {
        format, text, logo, closeness, look, redrawProduct: redraw,
        mode: ai ? (path as 'ai_same' | 'ai_scene') : 'real_photo',
        style: path === 'template' ? 'template' : 'quick',
        count: ai ? n : 1,
      };
      const out = await api.products.ads(product.id, body);
      setResults((old) => (append ? [...old, ...out.variants] : out.variants));
      setWarnings(out.warnings);
      setStatus('ready');
      queryClient.setQueryData<GeneratedImage[]>(queryKeys.images, (old) => [...out.variants, ...(old ?? [])]);
    } catch (err) {
      setFailReason(err instanceof ApiError && err.message && err.message !== err.code ? err.message : undefined);
      setStatus(err instanceof ApiError && err.code === 'no_credits' ? 'no_credits' : 'failed');
    } finally {
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
    }
  };

  if (products.isSuccess && usable.length === 0)
    return (
      <Card>
        <EmptyState
          tone="accent"
          icon={<Package className="size-6" />}
          title={t('images.productAd.noProducts.title')}
          description={t('images.productAd.noProducts.body')}
          action={<Link to="/app/products" className="font-semibold text-primary underline">{t('images.productAd.noProducts.cta')}</Link>}
        />
      </Card>
    );

  const options = (
    <form onSubmit={(e) => void run(count, false, e)} noValidate aria-label={t('images.productAd.title')} className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-5 shadow-sm xl:sticky xl:top-[calc(var(--topbar-height)+1.5rem)]">
      <Field label={t('images.productAd.product')}>
        {(c) => <Select {...c} value={productId} onValueChange={setProductId} options={usable.map((p) => ({ value: p.id, label: p.name }))} />}
      </Field>
      <ChoiceGroup
        legend={t('images.productAd.path')}
        value={path}
        onChange={(v) => setPath(v as Path)}
        options={(['quick', 'template', 'ai_same', 'ai_scene'] as const).map((p) => ({ value: p, label: t(`images.productAd.paths.${p}.label`), description: t(`images.productAd.paths.${p}.body`) }))}
      />
      {ai && (
        <ChoiceGroup legend={t('images.productAd.look')} value={look} onChange={(v) => setLook(v as ProductAdRequest['look'])} options={(['studio', 'natural'] as const).map((l) => ({ value: l, label: t(`images.productAd.looks.${l}`) }))} />
      )}
      {path === 'ai_scene' && (
        <ChoiceGroup legend={t('images.productAd.closeness')} value={closeness} onChange={(v) => setCloseness(v as ProductAdRequest['closeness'])} options={(['close', 'balanced', 'bold'] as const).map((c) => ({ value: c, label: t(`images.productAd.closenessLevels.${c}`) }))} />
      )}
      {ai && (
        <>
          <ChoiceGroup legend={t('images.productAd.count')} value={String(count)} onChange={(v) => setCount(Number(v))} options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: formatNumber(n, lang) }))} />
          <Switch label={t('images.productAd.redraw')} checked={redraw} onCheckedChange={setRedraw} />
          {redraw && <p className="-mt-3 text-sm text-muted-foreground">{t('images.productAd.redrawHelp')}</p>}
        </>
      )}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">{fromPosts('image.format')}</div>
        <ChoiceGroup legend={t('images.productAd.format')} value={format} onChange={(v) => setFormat(v as ProductAdFormat)} options={FORMATS.map((f) => ({ value: f, label: t(`images.productAd.formats.${f.replace(':', '_')}`) }))} />
      </div>

      <fieldset className="flex flex-col gap-3 rounded-md border border-border p-3">
        <legend className="px-1 text-sm font-semibold text-foreground">{t('images.productAd.text')}</legend>
        <Switch label={t('images.productAd.headline')} checked={text.headline} onCheckedChange={(v) => setT('headline', v)} />
        {text.headline && <Input dir="auto" maxLength={60} placeholder={product?.name} value={text.headlineText ?? ''} onChange={(e) => setT('headlineText', e.target.value || undefined)} aria-label={t('images.productAd.headline')} />}
        <Switch label={t('images.productAd.price')} checked={text.price} onCheckedChange={(v) => setT('price', v)} />
        {text.price && product && product.price === null && <p className="text-sm text-on-warning-soft">{t('images.productAd.noPrice')}</p>}
        <Switch label={t('images.productAd.tagline')} checked={text.tagline} onCheckedChange={(v) => setT('tagline', v)} />
        {text.tagline && <Input dir="auto" maxLength={80} value={text.taglineText ?? ''} onChange={(e) => setT('taglineText', e.target.value || undefined)} aria-label={t('images.productAd.tagline')} />}
        <Switch label={t('images.productAd.cta')} checked={text.cta} onCheckedChange={(v) => setT('cta', v)} />
        {text.cta && (
          <div className="flex flex-col gap-1">
            <Input dir="auto" maxLength={40} value={text.ctaText ?? ''} onChange={(e) => setT('ctaText', e.target.value || undefined)} aria-label={t('images.productAd.cta')} />
            {fromPosts('image.cta')}
          </div>
        )}
      </fieldset>
      <Switch label={t('images.productAd.logo')} checked={logo} onCheckedChange={setLogo} />

      <div className="flex flex-col gap-2">
        <Button type="submit" variant="ai" block loading={status === 'generating'} disabled={!product || notEnough}>
          {ai ? <Sparkles className="size-4" aria-hidden /> : <Wand2 className="size-4" aria-hidden />}
          {ai
            ? t('images.productAd.generateAi', { n: formatNumber(count, lang), cost: t('common.creditCost', { count: cost }) })
            : t('images.productAd.generateCode', { n: formatNumber(4, lang) })}
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
          <Coins className="size-4" aria-hidden />
          {ai ? t('images.productAd.costAi', { cost: t('common.creditCost', { count: cost }) }) : t('images.productAd.costFree')}
          {creditsLeft !== undefined && ai && ` · ${t('images.creditsLeft', { n: formatNumber(creditsLeft, lang) })}`}
        </p>
        {notEnough && <p className="rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">{t('images.notEnough')}</p>}
      </div>
    </form>
  );

  const output = (() => {
    if (status === 'idle')
      return (
        <Card>
          <EmptyState tone="accent" icon={<Package className="size-6" />} title={t('images.productAd.idle.title')} description={t('images.productAd.idle.body')} />
        </Card>
      );
    if (status === 'no_credits') return <Card><NoCreditsState /></Card>;
    if (status === 'failed') return <Card><AiFailedState description={failReason} onRetry={() => void run()} /></Card>;
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-foreground">{t('images.results.title')}</h2>
        {warnings.length > 0 && (
          <p className="flex items-start gap-1.5 rounded-md bg-info-soft p-3 text-sm text-on-info-soft">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {warnings.map((w) => t(`images.productAd.warnings.${w}`, { defaultValue: '' })).filter(Boolean).join(' ')}
          </p>
        )}
        <div className="grid grid-cols-2 items-start gap-4 @3xl:grid-cols-4">
          {results.map((v, i) => (
            <figure key={v.id} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-2">
              <img src={v.url} alt={t('images.results.image', { n: formatNumber(i + 1, lang) })} className={cn('w-full rounded-md object-cover', aspect[v.format] ?? 'aspect-square')} />
              <figcaption className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-sm text-muted-foreground">
                  {v.source === 'ai_product' ? t('images.productAd.madeAi') : t('images.productAd.madeCode')}
                </span>
                <a href={v.url} download className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-primary pointer-coarse:min-h-11">
                  <Download className="size-4" aria-hidden />
                  {t('images.productAd.download')}
                </a>
              </figcaption>
              {(v.quality.flags ?? []).length > 0 && (
                <p className="px-1 text-sm text-on-warning-soft">{(v.quality.flags ?? []).map((f) => t(`images.productAd.flags.${f}`, { defaultValue: '' })).filter(Boolean).join(' ')}</p>
              )}
            </figure>
          ))}
          {status === 'generating' && Array.from({ length: shown }, (_, i) => <ImageSkeleton key={`s${i}`} ratio={format === '9:16' ? 'story' : 'post'} label={t('images.progressLabel', { n: formatNumber(results.length + i + 1, lang) })} stage={t('images.productAd.working')} />)}
        </div>
        {ai && status === 'ready' && (
          <Button variant="secondary" onClick={() => void run(1, true)} disabled={creditsLeft !== undefined && creditsLeft < productAdAiCost}>
            <RefreshCw className="size-4" aria-hidden />
            {t('images.productAd.another', { cost: t('common.creditCost', { count: productAdAiCost }) })}
          </Button>
        )}
        <p className="text-sm text-muted-foreground">{ai ? t('common.aiLabel') : t('images.productAd.codeNote')}</p>
      </div>
    );
  })();

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
      {options}
      <div className="@container min-w-0 scroll-mt-24">{output}</div>
    </div>
  );
}
