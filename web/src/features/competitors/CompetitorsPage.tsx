import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CircleAlert, ClipboardPaste, ExternalLink, Info, Lightbulb, Plus, RefreshCw, ShieldAlert, Sparkles, Swords, ThumbsUp, TrendingUp, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { api, ApiError } from '@/api/client';
import { queryKeys, useBrandKit, useCompetitorAnalysis, useCompetitors, useCredits } from '@/api/hooks';
import { analysisCost, competitorPasteMax, maxCompetitors, type Competitor, type CompetitorAnalysis, type CompetitorProfile, type Recommendation } from '@/api/types';
import { AiProgress } from '@/components/ui/AiProgress';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { Input, Textarea } from '@/components/ui/Input';
import { Skeleton, SkeletonList } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { useWhen } from '@/lib/useWhen';
import { useNewPost } from '@/features/compose/useNewPost';

export function CompetitorsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const competitors = useCompetitors();
  const analysis = useCompetitorAnalysis();
  const credits = useCredits();
  const when = useWhen();
  const [refreshing, setRefreshing] = useState(false);

  const list = competitors.data ?? [];
  const result = analysis.data;
  const left = credits.data ? credits.data.total - credits.data.used : undefined;
  const cost = t('common.creditCost', { count: analysisCost });
  const stale = !!result && (result.covered.length !== list.length || list.some((c) => !result.covered.includes(c.id)));

  const refresh = async () => {
    setRefreshing(true);
    try {
      const made = await api.competitors.refresh();
      queryClient.setQueryData([...queryKeys.competitors, 'analysis'], made);
      void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
      toast({ tone: 'success', title: t('competitors.refreshed') });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'no_credits') toast({ tone: 'error', title: t('competitors.noCredits') });
      else if (e instanceof ApiError && (e.code === 'ai_unavailable' || e.code === 'ai_refused' || e.code === 'spend_cap')) toast({ tone: 'error', title: t('competitors.aiFailed') });
      else {
        console.error(e);
        toast({ tone: 'error', title: t('competitors.failed') });
      }
    } finally {
      setRefreshing(false);
    }
  };

  const refreshButton = (label = t('competitors.refresh', { cost })) => (
    <Button variant="ai" loading={refreshing} disabled={!list.length || (left !== undefined && left < analysisCost)} onClick={() => void refresh()}>
      <RefreshCw className="size-4" aria-hidden />
      {refreshing ? t('competitors.refreshing') : label}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground md:text-3xl">{t('competitors.title')}</h1>
          <p className="mt-1 max-w-2xl text-muted-foreground">{t('competitors.description')}</p>
        </div>
        {result && (
          <div className="flex flex-col items-end gap-1">
            {refreshButton()}
            <span className="text-sm text-muted-foreground">{t('competitors.updated', { when: when(result.updatedAt) })}</span>
          </div>
        )}
      </header>

      <CompetitorList list={list} loading={competitors.isLoading} />

      {stale && !refreshing && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-warning-soft p-4 text-on-warning-soft">
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <p className="flex-1">{t('competitors.stale')}</p>
        </div>
      )}

      {competitors.isLoading || analysis.isLoading ? (
        <SkeletonList rows={3} />
      ) : !list.length ? (
        <EmptyState icon={<Swords className="size-6" />} title={t('competitors.empty.title')} description={t('competitors.empty.body')} />
      ) : (
        <>
          <ComparisonTable list={list} you={result?.you} />
          {refreshing ? (
            <Card>
              <AiProgress title={t('competitors.refreshing')} stages={t('competitors.stages', { returnObjects: true }) as string[]} duration={3000} />
            </Card>
          ) : result ? (
            <>
              {result.limitedData && (
                <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-info-soft p-4 text-on-info-soft">
                  <Info className="mt-0.5 size-5 shrink-0" aria-hidden />
                  <div>
                    <p className="font-semibold">{t('competitors.thin.title')}</p>
                    <p dir="auto">{result.note || t('competitors.thin.body')}</p>
                  </div>
                </div>
              )}
              <Swot swot={result.swot} />
              {result.recommendations.length > 0 && <Recommendations recs={result.recommendations} />}
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
                {t('competitors.disclaimer')}
              </p>
            </>
          ) : (
            <EmptyState icon={<Sparkles className="size-6" />} tone="accent" title={t('competitors.swot.title')} description={t('competitors.swot.notReady')} action={refreshButton(t('competitors.swot.runFirst', { cost }))} />
          )}
        </>
      )}
    </div>
  );
}

function CompetitorList({ list, loading }: { list: Competitor[]; loading: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const [value, setValue] = useState('');
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState<string>();
  const [editing, setEditing] = useState<Competitor>();
  const [error, setError] = useState<string>();
  const [adding, setAdding] = useState(false);
  const full = list.length >= maxCompetitors;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.competitors });

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return setError(t('competitors.list.required'));
    if (pasted.trim().length > competitorPasteMax) return setPasteError(t('competitors.paste.tooLong', { n: formatNumber(competitorPasteMax, lang) }));
    setAdding(true);
    try {
      const c = await api.competitors.add(value, pasted);
      setValue('');
      setPasted('');
      refresh();
      toast({ tone: 'success', title: t('competitors.list.added', { name: c.name }) });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'duplicate') setError(t('competitors.list.duplicate'));
      else if (err instanceof ApiError && err.code === 'limit') setError(t('competitors.list.limit', { n: formatNumber(maxCompetitors, lang) }));
      else if (err instanceof ApiError && err.code === 'validation' && (err.details.fields as Record<string, string> | undefined)?.link) setError(t('competitors.list.badLink'));
      else if (err instanceof ApiError && (err.code === 'ai_unavailable' || err.code === 'ai_refused' || err.code === 'spend_cap')) toast({ tone: 'error', title: t('competitors.aiFailed') });
      else {
        console.error(err);
        toast({ tone: 'error', title: t('competitors.failed') });
      }
    } finally {
      setAdding(false);
    }
  };

  const remove = async (c: Competitor) => {
    await api.competitors.remove(c.id);
    refresh();
    toast({ tone: 'info', title: t('competitors.list.removed', { name: c.name }), actionLabel: t('competitors.list.undo'), onAction: () => void api.competitors.restore(c).then(refresh) });
  };

  return (
    <Card>
      <h2 className="font-semibold text-foreground">{t('competitors.list.title')}</h2>
      <form onSubmit={(e) => void add(e)} noValidate className="mt-3 flex flex-wrap items-start gap-2">
        <Field label={t('competitors.list.label')} help={full ? t('competitors.list.limit', { n: formatNumber(maxCompetitors, lang) }) : t('competitors.list.help', { n: formatNumber(maxCompetitors, lang) })} error={error} className="min-w-60 flex-1">
          {(c) => (
            <Input
              {...c}
              // Empty: follow the page direction so the placeholder reads right; typed text picks its own.
              dir={value ? 'auto' : undefined}
              value={value}
              disabled={full || adding}
              placeholder={t('competitors.list.placeholder')}
              onChange={(e) => {
                setValue(e.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <Button type="submit" className="mt-7" loading={adding} disabled={full}>
          <Plus className="size-5" aria-hidden />
          {adding ? t(pasted.trim() ? 'competitors.list.adding' : 'competitors.list.addingPlain') : t('competitors.list.add')}
        </Button>
        <Field
          label={t('competitors.paste.label')}
          help={t('competitors.paste.help', { used: formatNumber(pasted.length, lang), n: formatNumber(competitorPasteMax, lang) })}
          error={pasteError}
          className="basis-full"
        >
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={3}
              value={pasted}
              disabled={full || adding}
              placeholder={t('competitors.paste.placeholder')}
              onChange={(e) => {
                setPasted(e.target.value);
                setPasteError(undefined);
              }}
            />
          )}
        </Field>
      </form>
      {loading ? (
        <Skeleton className="mt-4 h-10 w-64" />
      ) : (
        list.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2">
            {list.map((c) => (
              <li key={c.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 ps-3 text-foreground">
                <bdi className="py-1.5 font-medium">{c.name}</bdi>
                <button type="button" onClick={() => setEditing(c)} className="transition-ui grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground" aria-label={t('competitors.paste.edit', { name: c.name })}>
                  <ClipboardPaste className="size-4" aria-hidden />
                </button>
                {c.link && (
                  <a href={c.link} target="_blank" rel="noreferrer noopener" className="transition-ui grid size-8 place-items-center rounded-full text-muted-foreground hover:text-foreground" aria-label={t('competitors.list.openLink', { name: c.name })}>
                    <ExternalLink className="size-4" aria-hidden />
                  </a>
                )}
                <button type="button" onClick={() => void remove(c)} className="transition-ui grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground" aria-label={t('competitors.list.remove', { name: c.name })}>
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )
      )}
      {editing && <PasteDialog competitor={editing} onClose={() => setEditing(undefined)} onSaved={refresh} />}
    </Card>
  );
}

/** C7: the owner pastes what they know about a competitor; the profile is read only from it. */
function PasteDialog({ competitor, onClose, onSaved }: { competitor: Competitor; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [text, setText] = useState(competitor.pastedText ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(competitor.pastedText ?? ''), [competitor]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length > competitorPasteMax) return setError(t('competitors.paste.tooLong', { n: formatNumber(competitorPasteMax, lang) }));
    setBusy(true);
    try {
      await api.competitors.updateText(competitor.id, text);
      onSaved();
      onClose();
      toast({ tone: 'success', title: t('competitors.paste.saved', { name: competitor.name }) });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError && err.code.startsWith('ai_') ? t('competitors.aiFailed') : t('competitors.failed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('competitors.paste.dialogTitle', { name: competitor.name })} description={t('competitors.paste.dialogBody')}>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        <Field label={t('competitors.paste.label')} help={t('competitors.paste.help', { used: formatNumber(text.length, lang), n: formatNumber(competitorPasteMax, lang) })} error={error}>
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={8}
              value={text}
              placeholder={t('competitors.paste.placeholder')}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={busy}>
            {busy ? t('competitors.list.adding') : t('competitors.paste.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function NotEnough() {
  const { t } = useTranslation();
  return <span className="text-sm text-muted-foreground">{t('competitors.notEnough')}</span>;
}

function PriceLevel({ level }: { level: 1 | 2 | 3 | null }) {
  const { t } = useTranslation();
  if (level == null) return <NotEnough />;
  const labels = t('competitors.table.priceLevels', { returnObjects: true }) as string[];
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex gap-0.5" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn('h-2 w-4 rounded-full', i <= level ? 'bg-primary' : 'bg-border')} />
        ))}
      </span>
      {labels[level]}
    </span>
  );
}

function Frequency({ n, max }: { n: number | null; max: number }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (n == null) return <NotEnough />;
  return (
    <span className="flex flex-col gap-1">
      <span className="tabular">{t('competitors.table.perWeek', { n: formatNumber(n, lang) })}</span>
      <span className="h-1.5 w-full max-w-28 overflow-hidden rounded-full bg-border" aria-hidden>
        <span className="block h-full rounded-full bg-primary" style={{ inlineSize: `${(n / max) * 100}%` }} />
      </span>
    </span>
  );
}

function ComparisonTable({ list, you }: { list: Competitor[]; you?: CompetitorProfile }) {
  const { t } = useTranslation();
  const brand = useBrandKit();
  const cols: { key: string; name: string; profile: CompetitorProfile; mine?: boolean }[] = [
    ...(you ? [{ key: 'you', name: brand.data?.brand_name ?? t('competitors.table.you'), profile: you, mine: true }] : []),
    ...list.map((c) => ({ key: c.id, name: c.name, profile: c.profile })),
  ];
  const max = Math.max(...cols.map((c) => c.profile.postsPerWeek ?? 0), 1);
  const rows: { key: string; label: string; cell: (p: CompetitorProfile) => React.ReactNode }[] = [
    { key: 'products', label: t('competitors.table.products'), cell: (p) => <List items={p.products} /> },
    { key: 'price', label: t('competitors.table.price'), cell: (p) => <PriceLevel level={p.priceLevel} /> },
    { key: 'frequency', label: t('competitors.table.frequency'), cell: (p) => <Frequency n={p.postsPerWeek} max={max} /> },
    { key: 'themes', label: t('competitors.table.themes'), cell: (p) => <List items={p.themes} /> },
    { key: 'strengths', label: t('competitors.table.strengths'), cell: (p) => <List items={p.strengths} /> },
  ];

  return (
    <section aria-labelledby="compare-title">
      <h2 id="compare-title" className="mb-3 text-lg font-semibold text-foreground">
        {t('competitors.table.title')}
      </h2>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <caption className="sr-only">{t('competitors.table.caption')}</caption>
          <thead>
            <tr className="border-b border-border bg-surface-2">
              <th scope="col" className="sticky start-0 z-10 w-36 bg-surface-2 p-3 text-start font-medium text-muted-foreground">
                {t('competitors.table.attribute')}
              </th>
              {cols.map((c) => (
                <th key={c.key} scope="col" className={cn('p-3 text-start font-semibold text-foreground', c.mine && 'bg-primary-soft text-on-primary-soft')}>
                  <bdi>{c.name}</bdi>
                  {c.mine && <span className="ms-1 font-normal">({t('competitors.table.you')})</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-border last:border-b-0">
                <th scope="row" className="sticky start-0 z-10 bg-surface p-3 text-start align-top font-medium text-muted-foreground">
                  {r.label}
                </th>
                {cols.map((c) => (
                  <td key={c.key} className={cn('p-3 align-top text-foreground', c.mine && 'bg-primary-soft/40')}>
                    {r.cell(c.profile)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function List({ items }: { items: string[] | null }) {
  if (!items?.length) return <NotEnough />;
  return (
    <ul className="flex flex-col gap-1" dir="auto">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}

const quadrants = [
  { key: 'strengths', Icon: ThumbsUp, cls: 'bg-success-soft text-on-success-soft' },
  { key: 'weaknesses', Icon: CircleAlert, cls: 'bg-danger-soft text-on-danger-soft' },
  { key: 'opportunities', Icon: TrendingUp, cls: 'bg-info-soft text-on-info-soft' },
  { key: 'threats', Icon: ShieldAlert, cls: 'bg-warning-soft text-on-warning-soft' },
] as const;

function Swot({ swot }: { swot: CompetitorAnalysis['swot'] }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="swot-title">
      <h2 id="swot-title" className="text-lg font-semibold text-foreground">
        {t('competitors.swot.title')}
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">{t('competitors.swot.subtitle')}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {quadrants.map(({ key, Icon, cls }) => (
          <Card key={key} className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 font-semibold text-foreground">
              <span className={cn('grid size-9 place-items-center rounded-full', cls)} aria-hidden>
                <Icon className="size-5" />
              </span>
              {t(`competitors.swot.${key}`)}
            </h3>
            {swot[key].length ? (
              <ul className="flex list-disc flex-col gap-1.5 ps-5 text-foreground marker:text-muted-foreground" dir="auto">
                {swot[key].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <NotEnough />
            )}
          </Card>
        ))}
      </div>
    </section>
  );
}

function Recommendations({ recs }: { recs: Recommendation[] }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const newPost = useNewPost();

  const go = (r: Recommendation) => {
    const a = r.action;
    if (a.tool === 'content' && a.kind === 'post') newPost({ topic: a.topic });
    else if (a.tool === 'content') navigate('/app/content', { state: { kind: a.kind, topic: a.topic } });
    else if (a.tool === 'images') navigate('/app/images', { state: { prompt: a.prompt } });
    else if (a.tool === 'scheduler') navigate('/app/scheduler');
    else navigate(a.occasionId ? `/app/occasions/${a.occasionId}` : '/app/occasions');
  };
  const label = (r: Recommendation) => (r.action.tool === 'content' ? (r.action.kind === 'reel' ? t('competitors.recs.reel') : t('competitors.recs.content')) : t(`competitors.recs.${r.action.tool}`));

  return (
    <section aria-labelledby="recs-title">
      <h2 id="recs-title" className="mb-3 flex items-center gap-2 text-lg font-semibold text-foreground">
        <Lightbulb className="size-5 text-accent-text" aria-hidden />
        {t('competitors.recs.title')}
      </h2>
      <Card className="p-0">
        <ol className="divide-y divide-border">
          {recs.map((r, i) => (
            <li key={r.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <span className="tabular grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft font-semibold text-on-primary-soft" aria-hidden>
                {formatNumber(i + 1, lang)}
              </span>
              <div className="min-w-0 flex-1" dir="auto">
                <p className="font-semibold text-foreground">{r.title}</p>
                <p className="text-sm text-muted-foreground">{r.why}</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => go(r)}>
                {label(r)}
                <ArrowLeft className="rtl-flip size-4 rotate-180" aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
      </Card>
    </section>
  );
}
