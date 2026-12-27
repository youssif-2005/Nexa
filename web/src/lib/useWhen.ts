import { useTranslation } from 'react-i18next';
import { formatDate, formatRelativeDays, formatTime, type Lang } from './format';

const DAY = 24 * 60 * 60 * 1000;

/** "Tomorrow, 5:00 PM" style label. */
export function useWhen() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  return (iso: string) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const d = new Date(iso);
    const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - start.getTime()) / DAY);
    const day = Math.abs(days) <= 1 ? formatRelativeDays(days, lang) : formatDate(d, lang, { weekday: 'long', day: 'numeric', month: 'short' });
    return t('dashboard.approvals.when', { day, time: formatTime(d, lang) });
  };
}
