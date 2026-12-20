import { lazy, Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/stores/ui';
import { Drawer } from '@/components/ui/Dialog';
import { Tooltip } from '@/components/ui/Tooltip';
import { SkeletonList } from '@/components/ui/Skeleton';

// The chat (with its cards and charts) loads the first time the panel opens, not with every page.
const PanelBody = lazy(() => import('./AssistantPanelBody'));

/** Floating button on every app page (hidden on mobile, where the bottom nav has it, and on the assistant page). */
export function AssistantFab() {
  const { t } = useTranslation();
  const setAssistantOpen = useUiStore((s) => s.setAssistantOpen);
  const { pathname } = useLocation();
  if (pathname.startsWith('/app/assistant')) return null;
  return (
    <Tooltip content={t('a11y.openAssistant')} side="top">
      <button
        type="button"
        onClick={() => setAssistantOpen(true)}
        aria-label={t('a11y.openAssistant')}
        className="transition-ui fixed bottom-6 end-6 z-[var(--z-sticky)] hidden size-14 place-items-center rounded-full bg-primary text-on-primary shadow-lg ring-4 ring-accent-soft hover:bg-primary-hover md:grid"
      >
        <Sparkles className="size-6" aria-hidden />
      </button>
    </Tooltip>
  );
}

/** The assistant as a side panel (full screen on phones). It continues the same conversation as the page. */
export function AssistantPanel() {
  const { t } = useTranslation();
  const { assistantOpen, setAssistantOpen } = useUiStore();
  return (
    <Drawer open={assistantOpen} onOpenChange={setAssistantOpen} title={t('assistant.title')} description={t('assistant.subtitle')} className="max-md:max-w-none">
      <Suspense fallback={<SkeletonList />}>
        <PanelBody onClose={() => setAssistantOpen(false)} />
      </Suspense>
    </Drawer>
  );
}
