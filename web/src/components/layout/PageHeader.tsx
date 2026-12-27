import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { locate } from './areas';

interface PageHeaderProps {
  title: string;
  description?: string;
  /** The single primary action of the page. */
  action?: ReactNode;
}

export function PageHeader({ title, description, action }: PageHeaderProps) {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  // A page is called what the menu calls it, so the owner always knows where they are.
  const page = locate(pathname, search).page;
  const name = page && page.to.split('?')[0] === pathname ? t(`main.pages.${page.key}`) : title;
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{name}</h1>
        {description && <p className="mt-1 text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}
