import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Coins, ImageIcon, Info, Search, SearchX, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { ApiError, api } from '@/api/client';
import { queryKeys, useBrandKit, useCredits, useImageIdeas, useImages } from '@/api/hooks';
import { imageCost, imagesPerRun, type GeneratedImage, type ImageRatio, type ImageRequest, type ImageStyle } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Checkbox';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { AiFailedState, EmptyState, ErrorState, NoCreditsState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { BrandLogo } from '@/features/onboarding/BrandLogo';
import { ImageCard, ImageSkeleton } from './ImageCard';
import { ProductAdStudio } from './ProductAdStudio';

const PROMPT_MAX = 200;
const RATIOS: ImageRatio[] = ['post', 'story', 'cover'];
const STYLES: ImageStyle[] = ['minimal', 'bold', 'photo', 'illustration', 'festive'];
const ratioShape: Record<ImageRatio, string> = { post: 'h-4 w-4', story: 'h-5 w-3', cover: 'h-3 w-5' };
const resultGrid: Record<ImageRatio, string> = {
  post: 'grid-cols-2 @3xl:grid-cols-4',
  story: 'grid-cols-2 @3xl:grid-cols-4',
  cover: 'grid-cols-1 @xl:grid-cols-2',
};

type Status = 'idle' | 'generating' | 'ready' | 'failed' | 'no_credits';

function useStage(active: boolean, stages: string[], duration: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active) return setI(0);
    const step = duration / stages.length;
    const timers = stages.slice(1).map((_, k) => setTimeout(() => setI(k + 1), step * (k + 1)));
    return () => timers.forEach(clearTimeout);
  }, [active, stages, duration]);
  return stages[i];
}

function Library({ onEditPrompt }: { onEditPrompt: (img: GeneratedImage) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const images = useImages();
  const [query, setQuery] = useState('');
  const [ratio, setRatio] = useState('all');
  const [style, setStyle] = useState('all');
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (images.data ?? []).filter((i) => (ratio === 'all' || i.ratio === ratio) && (style === 'all' || i.style === style) && (!q || i.prompt.toLowerCase().includes(q)));
  }, [images.data, query, ratio, style]);

  const remove = async (img: GeneratedImage) => {
    queryClient.setQueryData<GeneratedImage[]>(queryKeys.images, (old) => (old ?? []).filter((x) => x.id !== img.id));
    await api.images.remove(img.id);
    toast({
      tone: 'info',
      title: t('images.library.removed'),
      actionLabel: t('common.undo'),
      onAction: async () => {
        await api.images.restore(img);
        void queryClient.invalidateQueries({ queryKey: queryKeys.images });
      },
    });
  };

  if (images.isError) return <Card><ErrorState onRetry={() => void images.refetch()} /></Card>;
  if (images.isLoading)
    return (
      <LoadingRegion className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}
      </LoadingRegion>
    );
  if ((images.data ?? []).length === 0)
    return (
      <Card>
        <EmptyState icon={<ImageIcon className="size-6" />} title={t('images.library.emptyTitle')} description={t('images.library.emptyBody')} />
      </Card>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm md:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" aria-label={t('images.library.search')} placeholder={t('images.library.search')} value={query} onChange={(e) => setQuery(e.target.value)} className="ps-11" />
        </div>
        <Select aria-label={t('images.ratio')} className="md:w-44" value={ratio} onValueChange={setRatio} options={[{ value: 'all', label: t('images.library.allRatios') }, ...RATIOS.map((r) => ({ value: r, label: t(`images.ratios.${r}`) }))]} />
        <Select aria-label={t('images.style')} className="md:w-48" value={style} onValueChange={setStyle} options={[{ value: 'all', label: t('images.library.allStyles') }, ...STYLES.map((s) => ({ value: s, label: t(`images.styles.${s}`) }))]} />
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        {t('images.library.count', { n: formatNumber(list.length, lang) })}
      </p>
      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<SearchX className="size-6" />}
            title={t('images.library.noResultsTitle')}
            description={t('images.library.noResultsBody')}
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setQuery('');
                  setRatio('all');
                  setStyle('all');
                }}
              >
                {t('images.library.clearFilters')}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="@container">
          <div className="columns-2 gap-4 @3xl:columns-3 @6xl:columns-4 [&>*]:mb-4">
            {list.map((img, i) => (
              <ImageCard key={img.id} image={img} label={t('images.results.image', { n: formatNumber(i + 1, lang) })} showDate onEditPrompt={() => onEditPrompt(img)} onRemove={() => void remove(img)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ImagesPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'library' ? 'library' : params.get('tab') === 'product' ? 'product' : 'create';
  const brand = useBrandKit();
  const credits = useCredits();
  const ideas = useImageIdeas();
  const library = useImages();
  const wide = useMediaQuery('(min-width: 1280px)');
  const incoming = (location.state as { prompt?: string } | null)?.prompt;

  const [req, setReq] = useState<ImageRequest>(() => ({ prompt: incoming?.slice(0, PROMPT_MAX) ?? '', ratio: 'post', style: 'photo', useBrand: true }));
  const [fromContent] = useState(!!incoming);
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<Status>('idle');
  const [failReason, setFailReason] = useState<string>();
  const [results, setResults] = useState<GeneratedImage[]>([]);
  const [regenerating, setRegenerating] = useState<Record<string, boolean>>({});
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const stages = useMemo(() => t('images.stages', { returnObjects: true }) as string[], [t]);
  const stage = useStage(status === 'generating', stages, 3200);

  const creditsLeft = credits.data ? credits.data.total - credits.data.used : undefined;
  const notEnough = creditsLeft !== undefined && creditsLeft < imageCost;
  const set = <K extends keyof ImageRequest>(k: K, v: ImageRequest[K]) => setReq((r) => ({ ...r, [k]: v }));

  const generate = async (e?: FormEvent) => {
    e?.preventDefault();
    const prompt = req.prompt.trim();
    if (!prompt) {
      setError(t('images.promptRequired'));
      promptRef.current?.focus();
      return;
    }
    if (prompt.length > PROMPT_MAX) return setError(t('images.promptTooLong', { n: formatNumber(PROMPT_MAX, lang) }));
    setError(undefined);
    setStatus('generating');
    setResults([]);
    if (!wide) requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    try {
      const made = await api.images.generate({ ...req, prompt });
      setResults(made);
      setStatus('ready');
      queryClient.setQueryData<GeneratedImage[]>(queryKeys.images, (old) => [...made, ...(old ?? [])]);
    } catch (err) {
      setFailReason(err instanceof ApiError && err.message && err.message !== err.code ? err.message : undefined);
      setStatus(err instanceof ApiError && err.code === 'no_credits' ? 'no_credits' : 'failed');
    } finally {
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
    }
  };

  // The text on an image can be edited from its card; keep this run's results in step.
  useEffect(() => {
    const onUpdated = (e: Event) => {
      const next = (e as CustomEvent<GeneratedImage>).detail;
      setResults((list) => list.map((x) => (x.id === next.id ? next : x)));
    };
    window.addEventListener('nexa:image-updated', onUpdated);
    return () => window.removeEventListener('nexa:image-updated', onUpdated);
  }, []);

  const regenerate = async (img: GeneratedImage) => {
    setRegenerating((r) => ({ ...r, [img.id]: true }));
    try {
      const next = await api.images.regenerate(img.id);
      setResults((list) => list.map((x) => (x.id === img.id ? next : x)));
      queryClient.setQueryData<GeneratedImage[]>(queryKeys.images, (old) => (old ?? []).map((x) => (x.id === img.id ? next : x)));
      toast({ tone: 'success', title: t('images.results.regenerated') });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError && err.code === 'limit' ? t('images.results.regenerateLimit') : err instanceof ApiError && err.message && err.message !== err.code ? err.message : t('images.results.regenerateFailed') });
    } finally {
      setRegenerating((r) => ({ ...r, [img.id]: false }));
    }
  };

  const editPrompt = (img: GeneratedImage) => {
    setReq({ prompt: img.prompt, ratio: img.ratio, style: img.style, useBrand: img.useBrand });
    setParams({}, { replace: true });
    requestAnimationFrame(() => {
      promptRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      promptRef.current?.focus();
    });
  };

  const options = (
    <form onSubmit={(e) => void generate(e)} noValidate aria-label={t('images.title')} className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-5 shadow-sm xl:sticky xl:top-[calc(var(--topbar-height)+1.5rem)]">
      {fromContent && (
        <p className="flex items-start gap-2 rounded-md bg-info-soft p-3 text-sm text-on-info-soft">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('images.fromContent')}
        </p>
      )}
      <Field label={t('images.prompt')} help={t('images.promptHelp')} error={error} required>
        {(c) => (
          <Textarea
            {...c}
            ref={promptRef}
            dir="auto"
            rows={3}
            placeholder={t('images.promptPlaceholder')}
            value={req.prompt}
            onChange={(e) => {
              set('prompt', e.target.value);
              if (error && e.target.value.trim()) setError(undefined);
            }}
          />
        )}
      </Field>
      {ideas.data && (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-muted-foreground">{t('images.ideas')}:</span>
          {ideas.data.map((idea) => (
            <button key={idea} type="button" dir="auto" onClick={() => set('prompt', idea)} className="transition-ui min-h-9 rounded-full border border-border bg-surface px-3 text-sm text-foreground hover:bg-surface-2 pointer-coarse:min-h-11">
              {idea}
            </button>
          ))}
        </div>
      )}

      <ChoiceGroup
        legend={t('images.ratio')}
        value={req.ratio}
        onChange={(v) => set('ratio', v as ImageRatio)}
        options={RATIOS.map((r) => ({ value: r, label: t(`images.ratios.${r}`), icon: <span className={cn('inline-block rounded-[3px] border-2 border-current', ratioShape[r])} aria-hidden /> }))}
      />
      <ChoiceGroup legend={t('images.style')} value={req.style} onChange={(v) => set('style', v as ImageStyle)} options={STYLES.map((s) => ({ value: s, label: t(`images.styles.${s}`) }))} />

      <div className="flex flex-col gap-2 rounded-md border border-border p-3">
        <Switch label={t('images.useBrand')} checked={req.useBrand} onCheckedChange={(v) => set('useBrand', v)} />
        <Switch label={t('images.productAd.logo')} checked={!!req.logo} onCheckedChange={(v) => set('logo', v)} />
        {brand.data &&
          (req.useBrand ? (
            <div className="flex items-center gap-3">
              <BrandSurface colors={brand.data.colors} className="flex items-center gap-2">
                <span className="grid size-10 place-items-center overflow-hidden rounded-md border border-border" style={{ background: 'var(--brand-secondary)' }}>
                  <BrandLogo logo={brand.data.logo_url} name={brand.data.brand_name} alt={t('images.logoAlt', { name: brand.data.brand_name })} className="size-full" />
                </span>
                <span className="flex gap-1" role="img" aria-label={t('images.colorsLabel')}>
                  {(['primary', 'secondary', 'accent'] as const).map((k) => (
                    <span key={k} className="size-6 rounded-full border border-border" style={{ background: `var(--brand-${k})` }} />
                  ))}
                </span>
              </BrandSurface>
              <p className="min-w-0 text-sm text-muted-foreground">
                {t('images.brandApplied', { name: '\u2068' + brand.data.brand_name + '\u2069' })}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('images.brandOff')}</p>
          ))}
      </div>

      <div className="flex flex-col gap-2">
        <Button type="submit" variant="ai" block loading={status === 'generating'} disabled={notEnough}>
          <Sparkles className="size-4" aria-hidden />
          {t('images.generate', { n: formatNumber(imagesPerRun, lang), cost: t('common.creditCost', { count: imageCost }) })}
        </Button>
        {notEnough ? (
          <p className="flex flex-wrap items-center gap-x-2 rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">
            {t('images.notEnough')}
            <Link to="/app/settings?tab=billing" className="font-semibold underline">
              {t('images.upgrade')}
            </Link>
          </p>
        ) : (
          creditsLeft !== undefined && (
            <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
              <Coins className="size-4" aria-hidden />
              {t('images.creditsLeft', { n: formatNumber(creditsLeft, lang) })}
            </p>
          )
        )}
      </div>
    </form>
  );

  const output = (() => {
    if (status === 'idle')
      return (
        <Card>
          <EmptyState tone="accent" icon={<ImageIcon className="size-6" />} title={t('images.idle.title')} description={t('images.idle.body')} />
        </Card>
      );
    if (status === 'no_credits') return <Card><NoCreditsState /></Card>;
    if (status === 'failed') return <Card><AiFailedState description={failReason} onRetry={() => void generate()} /></Card>;
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-foreground">{t('images.results.title')}</h2>
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('images.results.note')}
        </p>
        <p className="sr-only" role="status">
          {status === 'generating' ? stage : t('images.results.title')}
        </p>
        <div className={cn('grid items-start gap-4', resultGrid[status === 'generating' ? req.ratio : (results[0]?.ratio ?? req.ratio)])}>
          {status === 'generating'
            ? Array.from({ length: imagesPerRun }, (_, i) => <ImageSkeleton key={i} ratio={req.ratio} label={t('images.progressLabel', { n: formatNumber(i + 1, lang) })} stage={stage} />)
            : results.map((img, i) => (
                <ImageCard
                  key={img.id}
                  image={img}
                  label={t('images.results.image', { n: formatNumber(i + 1, lang) })}
                  regenerating={!!regenerating[img.id]}
                  onRegenerate={() => void regenerate(img)}
                  onEditPrompt={() => editPrompt(img)}
                />
              ))}
        </div>
        <p className="text-sm text-muted-foreground">{t('common.aiLabel')}</p>
      </div>
    );
  })();

  return (
    <>
      <PageHeader title={t('images.title')} description={t('images.description')} />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'create' ? {} : { tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="create">{t('images.tabs.create')}</TabsTrigger>
          <TabsTrigger value="product">{t('images.tabs.product')}</TabsTrigger>
          <TabsTrigger value="library">{t('images.tabs.library', { n: formatNumber(library.data?.length ?? 0, lang) })}</TabsTrigger>
        </TabsList>
        <TabsContent value="create">
          <div className="grid items-start gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
            {options}
            <div ref={resultsRef} className="@container min-w-0 scroll-mt-24">
              {output}
            </div>
          </div>
        </TabsContent>
        <TabsContent value="product">
          <ProductAdStudio />
        </TabsContent>
        <TabsContent value="library">
          <Library onEditPrompt={editPrompt} />
        </TabsContent>
      </Tabs>
    </>
  );
}
