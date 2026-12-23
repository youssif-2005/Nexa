import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Bot, CalendarClock, Check, CheckCircle2, Lock, ShieldCheck, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { useNotifyList, useTelegram } from '@/api/hooks';
import type { InboxChannel } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { toast } from '@/stores/toast';
import { ChannelIcon } from '@/features/inbox/InboxPage';
import { FacebookSetup } from './FacebookSetup';
import { TelegramSetup as TelegramCard } from './TelegramSetup';

const soon: Exclude<InboxChannel, 'telegram'>[] = ['instagram', 'whatsapp'];

export function IntegrationsPage() {
  const { t } = useTranslation();
  const telegram = useTelegram();
  const connected = !!telegram.data?.connected;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t('integrationsPage.title')} description={t('integrationsPage.description')} />

      <section aria-labelledby="available-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="available-title" className="text-lg font-semibold text-foreground">
            {t('integrationsPage.available')}
          </h2>
          <Badge tone={connected ? 'success' : 'neutral'}>{t(connected ? 'integrationsPage.status.connected' : 'integrationsPage.status.notConnected')}</Badge>
        </div>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex flex-col gap-6">
            <TelegramCard />
            <FacebookSetup />
          </div>
          <Permissions />
        </div>
        {connected && (
          <div className="grid gap-4 sm:grid-cols-2">
            <UsedFor to="/app/scheduler" icon={<CalendarClock className="size-5" />} title={t('integrationsPage.uses.scheduler')} body={t('integrationsPage.uses.schedulerBody')} />
            <UsedFor to="/app/inbox" icon={<Bot className="size-5" />} title={t('integrationsPage.uses.chatbot')} body={t('integrationsPage.uses.chatbotBody')} />
          </div>
        )}
      </section>

      <ComingSoon />

      <p className="flex items-start gap-2 rounded-lg border border-border bg-surface-2 p-4 text-sm text-foreground">
        <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        {t('integrationsPage.security')}
      </p>
    </div>
  );
}

function Permissions() {
  const { t } = useTranslation();
  const can = t('integrationsPage.permissions.can', { returnObjects: true }) as string[];
  const cannot = t('integrationsPage.permissions.cannot', { returnObjects: true }) as string[];
  return (
    <Card className="flex flex-col gap-4">
      <h3 className="flex items-center gap-2 font-semibold text-foreground">
        <ShieldCheck className="size-5 text-primary" aria-hidden />
        {t('integrationsPage.permissions.title')}
      </h3>
      <div>
        <p className="mb-2 text-sm font-medium text-foreground">{t('integrationsPage.permissions.canTitle')}</p>
        <ul className="flex flex-col gap-2 text-sm text-foreground">
          {can.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-foreground">{t('integrationsPage.permissions.cannotTitle')}</p>
        <ul className="flex flex-col gap-2 text-sm text-foreground">
          {cannot.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <X className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-muted-foreground">{t('integrationsPage.permissions.revoke')}</p>
    </Card>
  );
}

function UsedFor({ to, icon, title, body }: { to: string; icon: ReactNode; title: string; body: string }) {
  return (
    <Link to={to} className="transition-ui flex items-start gap-3 rounded-lg border border-border bg-surface p-4 hover:bg-surface-2">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-on-primary-soft" aria-hidden>
        {icon}
      </span>
      <span>
        <span className="block font-semibold text-foreground">{title}</span>
        <span className="block text-sm text-muted-foreground">{body}</span>
      </span>
    </Link>
  );
}

function ComingSoon() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const notify = useNotifyList();

  const ask = async (c: InboxChannel) => {
    await api.inbox.notifyMe(c);
    void queryClient.invalidateQueries({ queryKey: ['notify-me'] });
    toast({ tone: 'success', title: t('inboxPage.roadmap.notified', { channel: t(`platforms.${c}`) }) });
  };

  return (
    <section aria-labelledby="soon-title" className="flex flex-col gap-4">
      <div>
        <h2 id="soon-title" className="text-lg font-semibold text-foreground">
          {t('integrationsPage.soon')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('integrationsPage.soonBody')}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {soon.map((c) => {
          const asked = notify.data?.includes(c);
          return (
            <Card key={c} className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-surface-2 text-muted-foreground" aria-hidden>
                  <ChannelIcon channel={c} className="size-5" />
                </span>
                <h3 className="flex-1 font-semibold text-foreground">{t(`platforms.${c}`)}</h3>
                <Badge>{t('inboxPage.roadmap.soon')}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">{t(`integrationsPage.channels.${c}`)}</p>
              <div className="mt-auto flex flex-col gap-2">
                <Button variant="secondary" size="sm" disabled>
                  {t('integrationsPage.connect')}
                </Button>
                <Button variant="ghost" size="sm" disabled={asked} onClick={() => void ask(c)}>
                  {asked ? <CheckCircle2 className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
                  {asked ? t('inboxPage.roadmap.asked') : t('inboxPage.roadmap.notify')}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
