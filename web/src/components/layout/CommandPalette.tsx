import { useEffect, useMemo, useState } from 'react';
import * as RD from '@radix-ui/react-dialog';
import { CalendarHeart, CornerDownLeft, Image, PenSquare, Search, Upload } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useUiStore } from '@/stores/ui';
import { accountArea, areas, assistantPage } from './areas';

/** Ctrl/Cmd+K: jump to pages and quick actions (no content search in the MVP). */
export function CommandPalette() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { commandOpen, setCommandOpen } = useUiStore();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!useUiStore.getState().commandOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setCommandOpen]);

  const items = useMemo(() => {
    const pages = [...areas.flatMap((a) => a.pages), assistantPage, ...accountArea.pages].map((p) => ({ id: p.key, group: 'pages', label: t(`main.pages.${p.key}`), icon: p.icon, to: p.to }));
    const actions = [
      { id: 'newPost', icon: PenSquare, to: '/app/create' },
      { id: 'newImage', icon: Image, to: '/app/images' },
      { id: 'uploadFile', icon: Upload, to: '/app/analyst' },
      { id: 'newCampaign', icon: CalendarHeart, to: '/app/occasions' },
    ].map((a) => ({ ...a, group: 'actions', label: t(`command.${a.id}`) }));
    const q = query.trim().toLowerCase();
    return [...actions, ...pages].filter((i) => !q || i.label.toLowerCase().includes(q));
  }, [query, t]);

  const go = (to: string) => {
    setCommandOpen(false);
    setQuery('');
    navigate(to);
  };

  return (
    <RD.Root open={commandOpen} onOpenChange={setCommandOpen}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-[var(--z-overlay)] bg-surface-overlay" />
        <RD.Content className="fixed inset-x-3 top-[12vh] z-[var(--z-modal)] mx-auto max-w-lg overflow-hidden rounded-xl border border-border bg-surface shadow-xl">
          <RD.Title className="sr-only">{t('command.title')}</RD.Title>
          <RD.Description className="sr-only">{t('command.placeholder')}</RD.Description>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="size-5 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, items.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === 'Enter' && items[active]) {
                  go(items[active].to);
                }
              }}
              placeholder={t('command.placeholder')}
              aria-label={t('command.placeholder')}
              role="combobox"
              aria-expanded
              aria-controls="command-list"
              aria-activedescendant={items[active] ? `cmd-${items[active].id}` : undefined}
              className="h-14 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <ul id="command-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
            {items.length === 0 && <li className="px-3 py-6 text-center text-muted-foreground">{t('command.noResults')}</li>}
            {items.map((item, i) => (
              <li key={item.id} id={`cmd-${item.id}`} role="option" aria-selected={i === active}>
                {(i === 0 || items[i - 1].group !== item.group) && (
                  <p className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{t(`command.${item.group}`)}</p>
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(item.to)}
                  className={cn('flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-start text-foreground', i === active && 'bg-surface-2')}
                >
                  <item.icon className="size-4 text-muted-foreground" aria-hidden />
                  <span className="flex-1">{item.label}</span>
                  {i === active && <CornerDownLeft className="rtl-flip size-4 text-muted-foreground" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
