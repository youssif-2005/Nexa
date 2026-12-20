import { useEffect, type ReactNode } from 'react';
import { DirectionProvider } from '@radix-ui/react-direction';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './queryClient';
import i18n from '@/i18n';
import { applyDocumentSettings, useUiStore } from '@/stores/ui';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { Toaster } from '@/components/ui/Toaster';
import { ErrorBoundary } from '@/pages/ErrorPage';

export function Providers({ children }: { children: ReactNode }) {
  const theme = useUiStore((s) => s.theme);
  const lang = useUiStore((s) => s.lang);

  useEffect(() => {
    applyDocumentSettings(theme, lang);
    if (i18n.language !== lang) void i18n.changeLanguage(lang);
  }, [theme, lang]);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <DirectionProvider dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <TooltipProvider>
            {children}
            <Toaster />
          </TooltipProvider>
        </DirectionProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
