import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, Bell, CheckCircle2, Inbox, Star, TrendingUp, Users, Video } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { useNotifyList } from '@/api/hooks';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { toast } from '@/stores/toast';

const items = [
  { id: 'socialAnalytics', Icon: BarChart3 },
  { id: 'unifiedInbox', Icon: Inbox },
  { id: 'crm', Icon: Users },
  { id: 'forecast', Icon: TrendingUp },
  { id: 'video', Icon: Video },
  { id: 'reviews', Icon: Star },
] as const;

/** Roadmap tools shown as polished "coming soon" cards (not built in the MVP). */
export function RoadmapSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const notify = useNotifyList();

  const ask = async (id: string) => {
    await api.inbox.notifyMe(id);
    void queryClient.invalidateQueries({ queryKey: ['notify-me'] });
    toast({ tone: 'success', title: t('dashboard.roadmap.notified', { tool: t(`dashboard.roadmap.items.${id}.title`) }) });
  };

  return (
    <section aria-labelledby="roadmap-heading" className="flex flex-col gap-4">
      <div>
        <h2 id="roadmap-heading" className="text-lg font-semibold text-foreground">
          {t('dashboard.roadmap.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('dashboard.roadmap.body')}</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 @4xl:grid-cols-3">
        {items.map(({ id, Icon }) => {
          const asked = notify.data?.includes(id);
          return (
            <li key={id} className="flex flex-col gap-3 rounded-lg border border-dashed border-border-strong bg-surface p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground" aria-hidden>
                  <Icon className="size-5" />
                </span>
                <h3 className="flex-1 font-semibold text-foreground">{t(`dashboard.roadmap.items.${id}.title`)}</h3>
                <Badge>{t('dashboard.roadmap.soon')}</Badge>
              </div>
              <p className="flex-1 text-sm text-muted-foreground">{t(`dashboard.roadmap.items.${id}.body`)}</p>
              <Button variant="ghost" size="sm" className="self-start" disabled={asked} onClick={() => void ask(id)}>
                {asked ? <CheckCircle2 className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
                {asked ? t('inboxPage.roadmap.asked') : t('inboxPage.roadmap.notify')}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
