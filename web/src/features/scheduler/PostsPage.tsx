import { useEffect, useState } from 'react';
import { PenLine } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { usePosts } from '@/api/hooks';
import type { PostStatus, ScheduledPost } from '@/api/types';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonList } from '@/components/ui/Skeleton';
import { useLang, useWhenLabel } from '@/features/compose/parts';
import { useToday } from '@/features/dashboard/today';
import { AutopilotPanel } from './AutopilotPanel';
import { PostThumb } from './parts';
import { PostEditor } from './PostEditor';
import { MainAction, PostMenu, usePostActions, whyKey } from './postActions';

/** Publishing: every post in one list, or the Autopilot page (?tab=autopilot). */
export function PostsPage() {
  const [params] = useSearchParams();
  if (params.get('tab') === 'autopilot') return <AutopilotPage />;
  return (
    <>
      <Posts />
      <LinkedPost />
    </>
  );
}

const filters: { key: string; is: PostStatus[] }[] = [
  { key: 'all', is: ['pending', 'scheduled', 'draft', 'failed', 'missed', 'published'] },
  { key: 'pending', is: ['pending'] },
  { key: 'scheduled', is: ['scheduled'] },
  { key: 'draft', is: ['draft'] },
  { key: 'published', is: ['published'] },
];

function Posts() {
  const { t } = useTranslation();
  const lang = useLang();
  const label = useWhenLabel();
  const d = useToday();
  const a = usePostActions();
  const [filter, setFilter] = useState('all');
  if (d.loading) return <SkeletonList rows={5} />;
  const wanted = filters.find((f) => f.key === filter)!.is;
  // What needs a decision comes first, what already happened comes last.
  const list = [...d.trouble, ...d.pending, ...d.upcoming, ...d.drafts, ...d.published].filter((p) => wanted.includes(p.status));
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-foreground">{t('main.pages.posts')}</h1>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('main.posts.filter')}>
        {filters.map((f) => {
          const n = [...d.trouble, ...d.pending, ...d.upcoming, ...d.drafts, ...d.published].filter((p) => f.is.includes(p.status)).length;
          return (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={cn('transition-ui min-h-11 rounded-full border px-4', filter === f.key ? 'border-primary bg-primary-soft font-semibold text-on-primary-soft' : 'border-border text-foreground hover:bg-surface-2')}>
              {t(`main.posts.filters.${f.key}`)} <span className="tabular">{formatNumber(n, lang)}</span>
            </button>
          );
        })}
      </div>
      {list.length === 0 ? (
        <EmptyState
          icon={<PenLine className="size-6" />}
          title={t('main.posts.empty')}
          description={t('main.posts.emptyBody')}
          action={
            <Button asChild>
              <Link to="/app/create">{t('main.newPost')}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
          {list.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-4 p-4">
              <PostThumb post={p} className="size-20" />
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-semibold text-foreground">{label(p.scheduledAt)}</p>
                <p dir="auto" className="mt-1 line-clamp-2 text-muted-foreground">
                  {p.caption}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={p.status} />
                  {(p.status === 'failed' || p.status === 'missed') && <span className="text-sm text-muted-foreground">{t(whyKey(p))}</span>}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <MainAction post={p} actions={a} />
                <PostMenu post={p} actions={a} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {a.editor}
    </div>
  );
}

/** ?post=<id> (the "edit" link in the owner's Telegram approval message) opens that post once. */
function LinkedPost() {
  const [params, setParams] = useSearchParams();
  const { data } = usePosts();
  const [post, setPost] = useState<ScheduledPost>();
  const id = params.get('post');
  useEffect(() => {
    if (!id || !data) return;
    setPost(data.find((p) => p.id === id));
    const next = new URLSearchParams(params);
    next.delete('post');
    setParams(next, { replace: true });
  }, [id, data, params, setParams]);
  return <PostEditor open={!!post} onOpenChange={(o) => !o && setPost(undefined)} post={post} />;
}

function AutopilotPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t('main.pages.autopilot')}</h1>
        <p className="mt-1 text-muted-foreground">{t('main.autopilotBody')}</p>
      </div>
      <AutopilotPanel onShowApprovals={() => navigate('/app/scheduler')} />
      <Coming />
    </div>
  );
}

/** What Autopilot has ready: the page answers "so what will go out?" without a trip to the posts page. */
function Coming() {
  const { t } = useTranslation();
  const { data } = usePosts();
  const label = useWhenLabel();
  const actions = usePostActions();
  const next = (data ?? []).filter((p) => (p.status === 'pending' || p.status === 'scheduled') && new Date(p.scheduledAt).getTime() > Date.now()).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  if (!next.length) return null;
  return (
    <section aria-labelledby="coming-title">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="coming-title" className="text-lg font-semibold text-foreground">
          {t('main.comingTitle')}
        </h2>
        <Link to="/app/scheduler" className="font-medium text-primary hover:underline">
          {t('main.allPosts')}
        </Link>
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {next.slice(0, 5).map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 basis-60">
              <span className="tabular block font-medium text-foreground">{label(p.scheduledAt)}</span>
              <span dir="auto" className="line-clamp-1 text-muted-foreground">
                {p.caption}
              </span>
            </span>
            {p.status === 'pending' ? <MainAction post={p} actions={actions} /> : <StatusBadge status={p.status} />}
            <PostMenu post={p} actions={actions} />
          </li>
        ))}
      </ul>
      {actions.editor}
    </section>
  );
}
