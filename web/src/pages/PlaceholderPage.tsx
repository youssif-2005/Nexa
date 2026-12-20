import { Construction } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/layout/PageHeader';

interface PlaceholderProps {
  titleKey: string;
  section: number;
  inShell?: boolean;
}

/** Stand-in for pages that later sections build. */
export function PlaceholderPage({ titleKey, section, inShell }: PlaceholderProps) {
  const { t } = useTranslation();

  const body = (
    <Card className="mx-auto w-full max-w-xl">
      <EmptyState
        icon={<Construction className="size-6" />}
        title={t('placeholder.title')}
        description={t('placeholder.body', { section })}
        action={
          <div className="flex flex-col items-center gap-3">
            <Button asChild variant="secondary">
              <Link to="/styleguide">{t('placeholder.openStyleguide')}</Link>
            </Button>
          </div>
        }
      />
    </Card>
  );

  if (inShell)
    return (
      <>
        <PageHeader title={t(titleKey)} />
        {body}
      </>
    );
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-6">
      <h1 className="text-2xl font-bold text-foreground">{t(titleKey)}</h1>
      {body}
    </div>
  );
}
