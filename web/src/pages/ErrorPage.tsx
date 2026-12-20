import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertOctagon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';

/** Shown for unexpected crashes (router errorElement and the root boundary). */
export function ErrorPage() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6">
      <EmptyState
        tone="danger"
        icon={<AlertOctagon className="size-6" />}
        title={t('states.crashTitle')}
        description={t('states.crashBody')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => window.location.reload()}>{t('states.reload')}</Button>
            <Button variant="secondary" onClick={() => window.location.assign('/')}>
              {t('states.goHome')}
            </Button>
          </div>
        }
      />
    </div>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }
  render() {
    return this.state.failed ? <ErrorPage /> : this.props.children;
  }
}
