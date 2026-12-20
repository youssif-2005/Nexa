import type { ReactNode } from 'react';
import { AlertOctagon, Coins, PlugZap, RefreshCw, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { Button } from './Button';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  tone?: 'neutral' | 'danger' | 'warning' | 'accent';
  className?: string;
  /** Use 1 when the empty state is the whole page (404, missing item). */
  headingLevel?: 1 | 2 | 3;
}

const toneCls = {
  neutral: 'bg-primary-soft text-on-primary-soft',
  danger: 'bg-danger-soft text-on-danger-soft',
  warning: 'bg-warning-soft text-on-warning-soft',
  accent: 'bg-accent-soft text-accent-text',
};

/** Icon, one-line title, one sentence, one primary action. */
export function EmptyState({ icon, title, description, action, tone = 'neutral', className, headingLevel = 3 }: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div className={cn('flex flex-col items-center px-6 py-10 text-center', className)}>
      <div className={cn('mb-4 grid size-14 place-items-center rounded-full', toneCls[tone])} aria-hidden>
        {icon}
      </div>
      <Heading className="text-lg font-semibold text-foreground">{title}</Heading>
      <p className="mt-1 max-w-md text-muted-foreground">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Global states from the frontend prompt (section 5, "Global states"). */
export function ErrorState({ onRetry }: { onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      tone="danger"
      icon={<AlertOctagon className="size-6" />}
      title={t('states.errorTitle')}
      description={t('states.errorBody')}
      action={
        onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            <RefreshCw className="size-4" aria-hidden />
            {t('common.retry')}
          </Button>
        )
      }
    />
  );
}

/** `description`: the server's own explanation when it gave one (quota, safety block...). */
export function AiFailedState({ onRetry, description }: { onRetry?: () => void; description?: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      tone="accent"
      icon={<Sparkles className="size-6" />}
      title={t('states.aiFailedTitle')}
      description={description ?? t('states.aiFailedBody')}
      action={
        <Button variant="ai" onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden />
          {t('common.retry')}
        </Button>
      }
    />
  );
}

export function NoCreditsState() {
  const { t } = useTranslation();
  return (
    <EmptyState
      tone="warning"
      icon={<Coins className="size-6" />}
      title={t('states.noCreditsTitle')}
      description={t('states.noCreditsBody')}
      action={
        <Button asChild>
          <Link to="/app/settings?tab=billing">{t('states.upgrade')}</Link>
        </Button>
      }
    />
  );
}

export function NotConnectedState() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={<PlugZap className="size-6" />}
      title={t('states.notConnectedTitle')}
      description={t('states.notConnectedBody')}
      action={
        <Button asChild>
          <Link to="/app/integrations">{t('states.connect')}</Link>
        </Button>
      }
    />
  );
}
