import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '@/api/client';
import { queryKeys, useFacebook } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { ChannelIcon } from '@/features/inbox/InboxPage';
import { toast } from '@/stores/toast';

const RESULTS = ['connected', 'choose', 'fb_cancelled', 'fb_bad_state', 'fb_no_pages', 'fb_login_failed', 'fb_not_configured'];

/**
 * Facebook Page connection: consent, Facebook's own login window (the owner grants Pages there), then a
 * Page picker when more than one was granted. Facebook sends the browser back with ?facebook=<result>.
 */
export function FacebookSetup() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fb = useFacebook();
  const [params, setParams] = useSearchParams();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['facebook'] });
    void queryClient.invalidateQueries({ queryKey: ['can-schedule'] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };

  // The result of the round trip through Facebook, shown once.
  useEffect(() => {
    const result = params.get('facebook');
    if (!result) return;
    if (RESULTS.includes(result)) {
      const ok = result === 'connected' || result === 'choose';
      toast({ tone: ok ? 'success' : 'error', title: t(`integrationsPage.facebook.result.${result}`) });
    }
    params.delete('facebook');
    setParams(params, { replace: true });
    refresh();
  }, []);

  const c = fb.data;
  if (!c) return <Card className="h-32 animate-pulse" aria-busy />;

  const connect = async () => {
    setBusy(true);
    try {
      const { url } = await api.facebook.connect();
      window.location.assign(url);
    } catch (e) {
      setBusy(false);
      toast({ tone: 'error', title: e instanceof ApiError && e.message !== e.code ? e.message : t('integrationsPage.facebook.result.fb_login_failed') });
    }
  };

  const choose = async (pageId: string) => {
    setBusy(true);
    try {
      await api.facebook.choosePage(pageId);
      toast({ tone: 'success', title: t('integrationsPage.facebook.result.connected') });
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    await api.facebook.disconnect();
    refresh();
  };

  return (
    <Card className="flex flex-col gap-4">
      <header className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-info-soft text-on-info-soft" aria-hidden>
          <ChannelIcon channel="facebook" className="size-5" />
        </span>
        <div className="flex-1">
          <h2 className="text-lg font-semibold text-foreground">{t('integrationsPage.facebook.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('integrationsPage.facebook.subtitle')}</p>
        </div>
      </header>

      {!c.configured ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-surface-2 p-3 text-sm text-foreground">
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            {t('integrationsPage.facebook.notConfigured')}
          </p>
          <p className="text-muted-foreground">{t('integrationsPage.facebook.redirectHint')}</p>
          <code className="ltr-run break-all rounded-sm bg-surface px-2 py-1 font-mono text-xs">{c.redirectUri}</code>
        </div>
      ) : c.connected ? (
        <div className="flex flex-col gap-3">
          {c.lastError === 'invalid_token' ? (
            <p className="flex items-start gap-2 text-sm text-danger">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('integrationsPage.facebook.reconnect')}
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm font-medium text-foreground">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              {t('integrationsPage.facebook.connectedTo', { name: c.page?.name ?? '' })}
            </p>
          )}
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('integrationsPage.facebook.devNote')}
          </p>
          <div className="flex flex-wrap gap-2">
            {c.lastError === 'invalid_token' && (
              <Button size="sm" onClick={() => void connect()} disabled={busy}>
                {t('integrationsPage.facebook.connect')}
              </Button>
            )}
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="sm">
                  {t('integrationsPage.facebook.disconnect')}
                </Button>
              }
              title={t('integrationsPage.facebook.disconnectTitle')}
              description={t('integrationsPage.facebook.disconnectBody')}
              confirmLabel={t('integrationsPage.facebook.disconnect')}
              onConfirm={() => void disconnect()}
            />
          </div>
        </div>
      ) : c.choices?.length ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-foreground">{t('integrationsPage.facebook.chooseTitle')}</p>
          <ul className="flex flex-col gap-2">
            {c.choices.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-md border border-border p-3">
                <span className="font-medium text-foreground">{p.name}</span>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void choose(p.id)}>
                  {t('integrationsPage.facebook.choose')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Checkbox label={t('integrationsPage.facebook.consent')} checked={consent} onCheckedChange={setConsent} />
          <div>
            <Button onClick={() => void connect()} disabled={!consent || busy}>
              {busy ? t('integrationsPage.facebook.connecting') : t('integrationsPage.facebook.connect')}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
