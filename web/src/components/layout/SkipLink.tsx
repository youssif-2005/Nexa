import { useTranslation } from 'react-i18next';

/** Hidden until focused with the keyboard, then shown at the top start corner. */
export function SkipLink() {
  const { t } = useTranslation();
  return (
    <a
      href="#main"
      className="fixed start-4 top-3 z-[var(--z-tooltip)] -translate-y-24 rounded-md bg-primary px-4 py-3 font-semibold text-on-primary shadow-lg transition-transform focus-visible:translate-y-0"
    >
      {t('a11y.skipToContent')}
    </a>
  );
}
