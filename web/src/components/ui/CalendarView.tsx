import { useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber, formatTime, type Lang } from '@/lib/format';
import { Button } from './Button';
import { Tabs, TabsList, TabsTrigger } from './Tabs';

export interface CalendarEvent {
  id: string;
  date: string;
  label: string;
  tone?: 'neutral' | 'warning' | 'info' | 'success' | 'danger';
  /** Small icons before the label (platform, status), so state is never color alone. */
  icon?: ReactNode;
  /** Full text for the tooltip and screen readers (defaults to time + label). */
  description?: string;
}

interface CalendarViewProps {
  events: CalendarEvent[];
  onSelectEvent?: (id: string) => void;
  initialDate?: Date;
  /** 6 = Saturday (Egypt). */
  weekStartsOn?: number;
}

const toneCls: Record<NonNullable<CalendarEvent['tone']>, string> = {
  neutral: 'bg-surface-2 text-muted-foreground',
  warning: 'bg-warning-soft text-on-warning-soft',
  info: 'bg-info-soft text-on-info-soft',
  success: 'bg-success-soft text-on-success-soft',
  danger: 'bg-danger-soft text-on-danger-soft',
};

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function startOfWeek(d: Date, weekStartsOn: number) {
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  return addDays(d, -diff);
}

export function CalendarView({ events, onSelectEvent, initialDate = new Date(), weekStartsOn = 6 }: CalendarViewProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const [view, setView] = useState<'month' | 'week'>('month');
  const [cursor, setCursor] = useState(initialDate);
  const today = new Date();

  const days = useMemo(() => {
    if (view === 'week') {
      const start = startOfWeek(cursor, weekStartsOn);
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = startOfWeek(first, weekStartsOn);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [cursor, view, weekStartsOn]);

  const weekdayNames = days.slice(0, 7).map((d) => formatDate(d, lang, { weekday: 'short' }));
  const title = formatDate(cursor, lang, { month: 'long', year: 'numeric' });
  const step = (dir: 1 | -1) =>
    setCursor((c) => (view === 'week' ? addDays(c, dir * 7) : new Date(c.getFullYear(), c.getMonth() + dir, 1)));

  const eventsFor = (d: Date) => events.filter((e) => sameDay(new Date(e.date), d));
  const weeks = Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7));

  return (
    <div className="rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
        <div className="flex items-center gap-1">
          {/* Chevrons point in reading direction: "previous" points to the start side. */}
          <Button variant="ghost" size="icon-sm" onClick={() => step(-1)} aria-label={t(view === 'week' ? 'a11y.previousWeek' : 'a11y.previousMonth')}>
            <ChevronLeft className="rtl-flip size-5" aria-hidden />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => step(1)} aria-label={t(view === 'week' ? 'a11y.nextWeek' : 'a11y.nextMonth')}>
            <ChevronRight className="rtl-flip size-5" aria-hidden />
          </Button>
          <h3 className="ms-2 text-lg font-semibold text-foreground" aria-live="polite">
            {title}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setCursor(new Date())}>
            {t('calendar.today')}
          </Button>
          <Tabs value={view} onValueChange={(v) => setView(v as 'month' | 'week')}>
            <TabsList>
              <TabsTrigger value="month">{t('calendar.month')}</TabsTrigger>
              <TabsTrigger value="week">{t('calendar.week')}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed border-collapse">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              {weekdayNames.map((n) => (
                <th key={n} scope="col" className="px-2 py-2 text-center text-sm font-medium text-muted-foreground">
                  {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week, wi) => (
              <tr key={wi}>
                {week.map((d) => {
                  const inMonth = view === 'week' || d.getMonth() === cursor.getMonth();
                  const isToday = sameDay(d, today);
                  const list = eventsFor(d);
                  const visible = list.slice(0, view === 'week' ? 6 : 2);
                  return (
                    <td
                      key={d.toISOString()}
                      className={cn('border-t border-border p-1.5 align-top', view === 'week' ? 'h-56' : 'h-24', !inMonth && 'bg-surface-2')}
                      aria-label={formatDate(d, lang, { dateStyle: 'full' })}
                    >
                      <span
                        className={cn(
                          'tabular mb-1 grid size-7 place-items-center rounded-full text-sm',
                          isToday ? 'bg-primary font-semibold text-on-primary' : inMonth ? 'text-foreground' : 'text-muted-foreground',
                        )}
                        aria-current={isToday ? 'date' : undefined}
                      >
                        {formatNumber(d.getDate(), lang)}
                      </span>
                      <div className="flex flex-col gap-1">
                        {visible.map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => onSelectEvent?.(e.id)}
                            title={e.description ?? `${formatTime(e.date, lang)} · ${e.label}`}
                            aria-label={e.description}
                            className={cn('transition-ui truncate rounded-sm px-1.5 py-0.5 text-start text-xs hover:brightness-95', toneCls[e.tone ?? 'neutral'])}
                          >
                            {view === 'week' && <span className="tabular block">{formatTime(e.date, lang)}</span>}
                            <span className="flex min-w-0 items-center gap-1">
                              {e.icon && <span className="flex shrink-0 items-center gap-0.5" aria-hidden>{e.icon}</span>}
                              <span dir="auto" className="truncate">{e.label}</span>
                            </span>
                          </button>
                        ))}
                        {list.length > visible.length && (
                          <span className="px-1.5 text-xs text-muted-foreground">{t('calendar.more', { count: list.length - visible.length })}</span>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
