import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export function Logo({ to = '/app' }: { to?: string }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="flex items-center gap-2 rounded-md font-heading text-xl font-bold text-foreground" aria-label={t('common.appName')}>
      <span className="grid size-8 place-items-center rounded-md bg-primary text-on-primary" aria-hidden>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 18V6l12 12V6" />
        </svg>
      </span>
      <span className="ltr-run">{t('common.appName')}</span>
    </Link>
  );
}
