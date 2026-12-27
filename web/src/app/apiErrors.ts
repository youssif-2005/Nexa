import i18n from '@/i18n';
import { ApiError } from '@/api/http';
import { toast } from '@/stores/toast';

/** What to tell the owner about a failed request: the server's own sentence when it wrote one. */
export const errorText = (e: unknown) => (e instanceof ApiError && e.message && e.message !== e.code ? e.message : i18n.t('states.actionFailed'));

/** Safety net: a failed save or action that its screen did not handle still tells the owner, never silence. */
export function reportUnhandledApiErrors() {
  window.addEventListener('unhandledrejection', (event) => {
    if (!(event.reason instanceof ApiError) || event.reason.code === 'unauthenticated') return;
    event.preventDefault();
    toast({ tone: 'error', title: errorText(event.reason) });
  });
}
