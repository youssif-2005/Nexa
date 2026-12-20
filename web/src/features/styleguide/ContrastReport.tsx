import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import contrastPairs from '@tokens/contrast-pairs.json';
import { contrastRatio, isHex } from '@/lib/color';
import { cn } from '@/lib/cn';
import { formatNumber, type Lang } from '@/lib/format';
import { useUiStore } from '@/stores/ui';

interface Row {
  fg: string;
  bg: string;
  min: number;
  ratio: number;
}

const read = (cs: CSSStyleDeclaration, name: string) =>
  cs.getPropertyValue(`--color-${name}`).trim() || cs.getPropertyValue(`--${name}`).trim();

/** Live AA check of the current theme, from the same pairs as scripts/check-contrast.mjs. */
export function ContrastReport() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const theme = useUiStore((s) => s.theme);
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    // Measure after the new data-theme is on <html> (parent effects run after this one).
    const measure = () => {
    const cs = getComputedStyle(document.documentElement);
    setRows(
      contrastPairs.pairs.map(({ fg, bg, min }) => {
        const a = read(cs, fg);
        const b = read(cs, bg);
        return { fg, bg, min, ratio: isHex(a) && isHex(b) ? contrastRatio(a, b) : 0 };
      }),
    );
    };
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [theme]);

  const failing = rows.filter((r) => r.ratio < r.min).length;

  return (
    <div className="mt-4 rounded-lg border border-border bg-surface p-4">
      <p className={cn('mb-3 flex items-center gap-2 font-semibold', failing ? 'text-danger' : 'text-success')}>
        {failing ? <XCircle className="size-5" aria-hidden /> : <CheckCircle2 className="size-5" aria-hidden />}
        {t(failing ? 'styleguide.demo.contrastFail' : 'styleguide.demo.contrastPass')}
        <span className="text-sm font-normal text-muted-foreground">
          ({t('styleguide.demo.ratioText')} · {t('styleguide.demo.ratioUi')})
        </span>
      </p>
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => {
          const ok = r.ratio >= r.min;
          return (
            <li key={`${r.fg}-${r.bg}`} className="flex items-center gap-2 text-sm">
              <span
                className="grid size-6 shrink-0 place-items-center rounded-sm border border-border text-xs font-bold"
                style={{ background: `var(--color-${r.bg}, var(--${r.bg}))`, color: `var(--color-${r.fg}, var(--${r.fg}))` }}
                aria-hidden
              >
                {r.min === 3 ? '■' : 'A'}
              </span>
              <span className="ltr-run min-w-0 flex-1 truncate text-start font-mono text-xs text-muted-foreground">
                {r.fg} / {r.bg}
              </span>
              <span className={cn('tabular font-medium', ok ? 'text-foreground' : 'text-danger')}>{formatNumber(r.ratio, lang, { maximumFractionDigits: 2 })}</span>
              {ok ? <CheckCircle2 className="size-4 text-success" aria-label="AA" /> : <XCircle className="size-4 text-danger" aria-label="fail" />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
