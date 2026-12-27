import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bookmark, X, Clapperboard, Hash, Megaphone, MessageSquareText, PenLine, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { ApiError, api } from '@/api/client';
import { queryKeys, useBrandKit, useBusiness, useCredits, useImages, useSavedContent, useStyleDefaults } from '@/api/hooks';
import { ImageThumb } from '@/features/images/ImageCard';
import { contentCost, type ContentBrief, type ContentKind, type ContentVariant, type SavedContent } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { AiProgress } from '@/components/ui/AiProgress';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { AiFailedState, EmptyState, NoCreditsState } from '@/components/ui/EmptyState';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { BriefForm, TOPIC_MAX } from './BriefForm';
import { LibraryView } from './LibraryView';
import { ResultCard } from './ResultCard';

const KINDS: { kind: ContentKind; Icon: typeof Megaphone }[] = [
  { kind: 'post', Icon: MessageSquareText },
  { kind: 'ad', Icon: Megaphone },
  { kind: 'reel', Icon: Clapperboard },
  { kind: 'hashtags', Icon: Hash },
];

type Status = 'idle' | 'generating' | 'ready' | 'failed' | 'no_credits';
interface KindState {
  status: Status;
  brief?: ContentBrief;
  variants: ContentVariant[];
}
const emptyState = (): Record<ContentKind, KindState> => ({
  post: { status: 'idle', variants: [] },
  ad: { status: 'idle', variants: [] },
  reel: { status: 'idle', variants: [] },
  hashtags: { status: 'idle', variants: [] },
});

export function ContentPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const showLibrary = params.get('view') === 'library';
  const brand = useBrandKit();
  const defaults = useStyleDefaults();
  const business = useBusiness();
  const credits = useCredits();
  const saved = useSavedContent();
  const wide = useMediaQuery('(min-width: 1280px)');
  const location = useLocation();
  const images = useImages();
  const [imageId, setImageId] = useState<string | undefined>((location.state as { imageId?: string } | null)?.imageId);
  const attached = imageId ? images.data?.find((i) => i.id === imageId) : undefined;
  // Coming from Image Studio: start the brief from the image's description.
  useEffect(() => {
    if (attached) setBrief((b) => (b.topic ? b : { ...b, topic: attached.prompt }));
  }, [attached]);

  // Other tools (Competitors, Assistant) can open the studio with a kind and topic ready.
  const incoming = location.state as { kind?: ContentKind; topic?: string } | null;
  const [brief, setBrief] = useState<ContentBrief>({ kind: incoming?.kind ?? 'post', topic: incoming?.topic ?? '', platform: 'instagram', goal: 'sales', tone: 'friendly', language: 'egyptian' });
  const [topicError, setTopicError] = useState<string>();
  const [state, setState] = useState(emptyState);
  const [regenerating, setRegenerating] = useState<Record<string, boolean>>({});
  const [savedIds, setSavedIds] = useState<Record<string, string>>({}); // card id -> its item in the library
  const [briefOpen, setBriefOpen] = useState(false);
  const run = useRef<Partial<Record<ContentKind, number>>>({});
  const resultsRef = useRef<HTMLDivElement>(null);
  const stages = useMemo(() => t('content.stages', { returnObjects: true }) as string[], [t]);

  // Tone, language and goal start from what was learned from the owner's posts, else the Brand Kit and the
  // Business Profile (once).
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !brand.data || !business.data || defaults.isPending) return;
    seeded.current = true;
    const learned = defaults.data?.content;
    setBrief((b) => ({ ...b, tone: learned?.tone ?? brand.data.tone, language: learned?.language ?? brand.data.language, goal: business.data.goal }));
  }, [brand.data, business.data, defaults.isPending, defaults.data]);

  const kind = brief.kind;
  const current = state[kind];
  const cost = contentCost[kind];
  const creditsLeft = credits.data ? credits.data.total - credits.data.used : undefined;
  const hasResults = current.status !== 'idle';
  // Below 1280px the brief sits above the results and folds into one line once there are results.
  const briefFolded = !wide && hasResults && !briefOpen;

  const patch = (k: ContentKind, p: Partial<KindState>) => setState((s) => ({ ...s, [k]: { ...s[k], ...p } }));

  const generate = async () => {
    const topic = brief.topic.trim();
    if (!topic) return setTopicError(t('content.brief.topicRequired'));
    if (topic.length > TOPIC_MAX) return setTopicError(t('content.brief.topicTooLong', { n: formatNumber(TOPIC_MAX, lang) }));
    setTopicError(undefined);
    const asked = { ...brief, topic };
    const token = (run.current[asked.kind] ?? 0) + 1;
    run.current[asked.kind] = token;
    patch(asked.kind, { status: 'generating' });
    setBriefOpen(false);
    if (!wide) requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    try {
      const variants = await api.content.generate(asked);
      if (token !== run.current[asked.kind]) return;
      patch(asked.kind, { status: 'ready', brief: asked, variants });
    } catch (e) {
      if (token !== run.current[asked.kind]) return;
      patch(asked.kind, { status: e instanceof ApiError && e.code === 'no_credits' ? 'no_credits' : 'failed' });
    } finally {
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
    }
  };

  const regenerate = async (k: ContentKind, v: ContentVariant) => {
    const s = state[k];
    if (!s.brief) return;
    setRegenerating((r) => ({ ...r, [v.id]: true }));
    try {
      const next = await api.content.regenerate(s.brief, v.id, s.variants.map((x) => x.id));
      setState((st) => ({ ...st, [k]: { ...st[k], variants: st[k].variants.map((x) => (x.id === v.id ? next : x)) } }));
      toast({ tone: 'success', title: t('content.results.regenerated') });
    } catch (e) {
      toast({ tone: 'error', title: t(e instanceof ApiError && e.code === 'limit' ? 'content.results.regenerateLimit' : 'content.results.regenerateFailed') });
    } finally {
      setRegenerating((r) => ({ ...r, [v.id]: false }));
    }
  };

  const store = async (k: ContentKind, v: ContentVariant) => {
    const item = await api.content.save(v, state[k].brief!);
    queryClient.setQueryData<SavedContent[]>(queryKeys.savedContent, (old) => [item, ...(old ?? [])]);
    setSavedIds((m) => ({ ...m, [v.id]: item.id }));
    return item.id;
  };

  // A video is made from the saved idea, so the idea is saved first, with any edits made on the card since.
  const ensureSaved = async (k: ContentKind, v: ContentVariant) => {
    const id = savedIds[v.id];
    if (!id || !saved.data?.some((s) => s.id === id)) return store(k, v);
    await api.content.update(id, v);
    void queryClient.invalidateQueries({ queryKey: queryKeys.savedContent });
    return id;
  };

  const save = async (k: ContentKind, v: ContentVariant) => {
    try {
      await store(k, v);
    } catch {
      return toast({ tone: 'error', title: t('content.results.saveFailed') });
    }
    toast({ tone: 'success', title: t('content.results.savedToast'), actionLabel: t('content.results.openLibrary'), onAction: () => setParams({ view: 'library' }) });
  };

  const label = (k: ContentKind, i: number) => (k === 'ad' ? t('content.results.abVariant', { letter: String.fromCharCode(65 + i) }) : t('content.results.variant', { n: formatNumber(i + 1, lang) }));

  const results = (k: ContentKind) => {
    const s = state[k];
    if (s.status === 'idle')
      return (
        <Card>
          <EmptyState tone="accent" icon={<PenLine className="size-6" />} title={t('content.idle.title')} description={t('content.idle.body')} />
        </Card>
      );
    if (s.status === 'generating')
      return (
        <Card>
          <AiProgress title={t('content.generatingTitle')} stages={stages} duration={1800} />
        </Card>
      );
    if (s.status === 'no_credits') return <Card><NoCreditsState /></Card>;
    if (s.status === 'failed') return <Card><AiFailedState onRetry={() => void generate()} /></Card>;
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-foreground">{t('content.results.title')}</h2>
          <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-sm font-medium text-accent-text">
            <Sparkles className="size-3.5" aria-hidden />
            {t('common.aiContext')}
          </span>
        </div>
        {k === 'ad' && <p className="text-sm text-muted-foreground">{t('content.results.abHint')}</p>}
        <div className="grid items-start gap-4 @4xl:grid-cols-3">
          {s.variants.map((v, i) => (
            <ResultCard
              key={v.id}
              variant={v}
              label={label(k, i)}
              saved={!!savedIds[v.id]}
              regenerating={!!regenerating[v.id]}
              onChange={(next) => setState((st) => ({ ...st, [k]: { ...st[k], variants: st[k].variants.map((x) => (x.id === v.id ? next : x)) } }))}
              onRegenerate={() => void regenerate(k, v)}
              onSave={() => void save(k, v)}
              savedId={savedIds[v.id]}
              ensureSaved={() => ensureSaved(k, v)}
              image={k === 'post' ? attached : undefined}
            />
          ))}
        </div>
      </div>
    );
  };

  const libraryCount = saved.data?.length;

  if (showLibrary)
    return (
      <>
        <PageHeader
          title={t('content.library.title')}
          action={
            <Button variant="secondary" onClick={() => setParams({})}>
              <ArrowLeft className="rtl-flip size-4" aria-hidden />
              {t('content.backToStudio')}
            </Button>
          }
        />
        <LibraryView />
      </>
    );

  return (
    <>
      <PageHeader
        title={t('content.title')}
        description={t('content.description')}
        action={
          <Button variant="secondary" asChild>
            <Link to="?view=library">
              <Bookmark className="size-4" aria-hidden />
              {t('content.libraryLink', { n: formatNumber(libraryCount ?? 0, lang) })}
            </Link>
          </Button>
        }
      />
      <div className="grid items-start gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <section aria-labelledby="brief-title" className="rounded-lg border border-border bg-surface p-5 shadow-sm xl:sticky xl:top-[calc(var(--topbar-height)+1.5rem)]">
          <div className="flex items-center justify-between gap-3">
            <h2 id="brief-title" className={cn('text-lg font-semibold text-foreground', briefFolded && 'sr-only')}>
              {t('content.brief.title')}
            </h2>
            {briefFolded && (
              <p dir="auto" className="min-w-0 truncate text-foreground">
                {t('content.brief.summary', { topic: current.brief?.topic ?? brief.topic, platform: t(`platforms.${brief.platform}`), tone: t(`onboarding.tones.${brief.tone}`) })}
              </p>
            )}
            {!wide && hasResults && (
              <Button variant="ghost" size="sm" aria-expanded={!briefFolded} aria-controls="brief-body" onClick={() => setBriefOpen((o) => !o)}>
                {t(briefFolded ? 'content.brief.editBrief' : 'content.brief.hideBrief')}
              </Button>
            )}
          </div>
          {attached && (
            <div className="mt-4 flex items-center gap-3 rounded-md border border-border bg-surface-2 p-2">
              <ImageThumb image={attached} className="w-14 shrink-0 rounded" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{t('images.attached.title')}</p>
                <p className="text-sm text-muted-foreground">{t('images.attached.body')}</p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={t('images.attached.remove')} onClick={() => setImageId(undefined)}>
                <X className="size-4" aria-hidden />
              </Button>
            </div>
          )}
          <div id="brief-body" className={cn('mt-4', briefFolded && 'hidden')}>
            <BriefForm
              brief={brief}
              onChange={(b) => {
                setBrief(b);
                if (topicError && b.topic.trim()) setTopicError(undefined);
              }}
              onSubmit={() => void generate()}
              brand={brand.data}
              learned={defaults.data?.content}
              cost={cost}
              creditsLeft={creditsLeft}
              busy={current.status === 'generating'}
              error={topicError}
            />
          </div>
        </section>

        <div ref={resultsRef} className="@container min-w-0 scroll-mt-24">
          <Tabs value={kind} onValueChange={(v) => setBrief((b) => ({ ...b, kind: v as ContentKind }))}>
            <TabsList aria-label={t('content.title')} className="w-full sm:w-auto">
              {KINDS.map(({ kind: k, Icon }) => (
                <TabsTrigger key={k} value={k}>
                  <Icon className="size-4" aria-hidden />
                  {t(`content.kinds.${k}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            {KINDS.map(({ kind: k }) => (
              <TabsContent key={k} value={k}>
                {results(k)}
              </TabsContent>
            ))}
          </Tabs>
        </div>
      </div>
    </>
  );
}
