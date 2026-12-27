import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/stores/ui';
import { Drawer } from '@/components/ui/Dialog';
import { SkeletonList } from '@/components/ui/Skeleton';

// The chat (with its cards and charts) loads the first time the panel opens, not with every page.
const PanelBody = lazy(() => import('./AssistantPanelBody'));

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
