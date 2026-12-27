import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BarChart3, CalendarClock, CalendarHeart, ImagePlus, Lightbulb, PenLine, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatTime } from '@/lib/format';
import type { AssistantCard as Card } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { HBarChart } from '@/components/charts/Charts';
import { useUiStore } from '@/stores/ui';
import { useLang } from '@/features/analyst/AnalysisView';
import { SensitiveBadge } from '@/features/occasions/parts';
import { PostEditor } from '@/features/scheduler/PostEditor';
import { useNewPost } from '@/features/compose/useNewPost';

const icons = { post: PenLine, campaign: CalendarHeart, chart: BarChart3, image: ImagePlus, tool: Lightbulb } as const;

/** An action card under an answer: the result, plus buttons that hand it to the right tool. */
export function AssistantCard({ card }: { card: Card }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const newPost = useNewPost();
  const setAssistantOpen = useUiStore((s) => s.setAssistantOpen);
  const [editorOpen, setEditorOpen] = useState(false);
  const Icon = icons[card.kind];

  // Leaving the chat from the floating panel closes it, so the tool is visible.
  const go = (to: string, state?: unknown) => {
    setAssistantOpen(false);
    navigate(to, { state });
  };

  let body: ReactNode = null;
  let actions: ReactNode = null;

  if (card.kind === 'post') {
    body = (
      <p dir="auto" className="line-clamp-6 whitespace-pre-line text-foreground">
        {card.caption}
      </p>
    );
    actions = (
      <>
        <Button size="sm" onClick={() => setEditorOpen(true)}>
          <CalendarClock className="size-4" aria-hidden />
          {t('assistantPage.cards.addToScheduler')}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => { setAssistantOpen(false); newPost({ topic: card.topic, text: card.caption }); }}>
          {t('assistantPage.cards.editInContent')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => go('/app/images', { prompt: card.topic })}>
          <ImagePlus className="size-4" aria-hidden />
          {t('assistantPage.cards.makeImage')}
        </Button>
      </>
    );
  } else if (card.kind === 'campaign') {
    body = (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-foreground">{card.occasionName}</p>
          <span className="text-sm text-muted-foreground">{formatDate(card.date, lang, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          {card.sensitive && <SensitiveBadge />}
        </div>
        <p className="text-sm text-foreground">
          <span className="font-medium">{t('assistantPage.cards.offer')}: </span>
          {card.offer ? <bdi>{card.offer}</bdi> : t('assistantPage.cards.noOffer')}
        </p>
        <ol className="flex flex-col gap-1.5 border-s-2 border-border ps-3 text-sm">
          {card.steps.map((s) => (
            <li key={s.piece} className="flex flex-wrap justify-between gap-x-3 text-foreground">
              <span>{t(`assistantPage.cards.steps.${s.piece}`)}</span>
              <span className="tabular text-muted-foreground">
                {formatDate(s.at, lang, { weekday: 'short', day: 'numeric', month: 'short' })} · {formatTime(s.at, lang)}
              </span>
            </li>
          ))}
        </ol>
      </div>
    );
    actions = (
      <Button size="sm" onClick={() => go(`/app/occasions/${card.occasionId}`)}>
        {t('assistantPage.cards.reviewCampaign')}
        <ArrowLeft className="rtl-flip size-4 rotate-180" aria-hidden />
      </Button>
    );
  } else if (card.kind === 'chart') {
    body = (
      <div>
        <p className="mb-1 text-sm font-medium text-foreground">{card.title}</p>
        <HBarChart height={180} data={card.data} format="currency" seriesName={t('analyst.charts.revenue')} />
      </div>
    );
    actions = (
      <Button size="sm" variant="secondary" onClick={() => go('/app/analyst')}>
        {t('assistantPage.cards.openAnalyst')}
      </Button>
    );
  } else if (card.kind === 'image') {
    body = (
      <p dir="auto" className="rounded-md bg-surface-2 px-3 py-2 text-foreground">
        {card.prompt}
      </p>
    );
    actions = (
      <Button size="sm" onClick={() => go('/app/images', { prompt: card.prompt })}>
        <Sparkles className="size-4" aria-hidden />
        {t('assistantPage.cards.openInImages')}
      </Button>
    );
  } else {
    const paths = { analyst: '/app/analyst', scheduler: '/app/scheduler', competitors: '/app/competitors', occasions: '/app/occasions', brand: '/app/brand', content: '/app/content', images: '/app/images' };
    actions = (
      <Button size="sm" variant="secondary" onClick={() => go(paths[card.tool])}>
        {t(`assistantPage.cards.tools.${card.tool}`)}
        <ArrowLeft className="rtl-flip size-4 rotate-180" aria-hidden />
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3">
      {card.kind !== 'tool' && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Icon className="size-3.5" aria-hidden />
          {t(`assistantPage.cards.${card.kind}`)}
        </p>
      )}
      {body}
      <div className="flex flex-wrap gap-2">{actions}</div>
      {card.kind === 'post' && <PostEditor open={editorOpen} onOpenChange={setEditorOpen} initialCaption={card.caption} />}
    </div>
  );
}
