import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ExternalLink, Send } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { api, ApiError } from '@/api/client';
import { queryKeys } from '@/api/hooks';
import type { TelegramConnection, TelegramLinkCode } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { toast } from '@/stores/toast';

/** The server explains each failure in the owner's language; fall back to a generic line. */
const say = (e: unknown, fallback: string) => (e instanceof ApiError && e.message && e.message !== e.code ? e.message : fallback);

const code = <code className="ltr-run rounded-sm bg-surface-2 px-1 font-mono text-sm" />;
const strong = <span className="ltr-run font-medium text-foreground" />;

/**
 * Telegram setup as a guided checklist (Phase 4b): 1 bot token, 2 channel, 3 owner's own chat, 4 test message.
 * Collapses to a short summary once everything works.
 */
export function TelegramSetup() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [linkCode, setLinkCode] = useState<TelegramLinkCode>();
  const [editing, setEditing] = useState<'bot' | 'channel' | null>(null);
  // Polls while we wait for something that happens inside Telegram (Start pressed, bot made admin).
  const conn = useQuery({
    queryKey: queryKeys.telegram,
    queryFn: api.telegram.get,
    refetchInterval: (q) => {
      const c = q.state.data;
      if (!c?.connected) return false;
      return (linkCode && !c.ownerLinked) || !c.channel?.ok ? 4000 : false;
    },
  });
  const c = conn.data;

  const refresh = (next?: TelegramConnection) => {
    if (next) queryClient.setQueryData(queryKeys.telegram, next);
    void queryClient.invalidateQueries({ queryKey: queryKeys.telegram });
    void queryClient.invalidateQueries({ queryKey: ['telegram-connected'] });
    void queryClient.invalidateQueries({ queryKey: ['can-schedule'] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };

  if (!c) return <Card className="h-40 animate-pulse" aria-busy />;

  const botOk = c.connected && c.lastError !== 'invalid_token';
  const channelOk = !!c.channel?.ok;
  const ownerOk = !!c.ownerLinked;
  const allDone = botOk && channelOk && ownerOk && !editing;
  const bot = c.botName ? `@${c.botName}` : '';

  if (allDone) return <ReadySummary c={c} bot={bot} onEdit={setEditing} refresh={refresh} />;

  return (
    <Card className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-info-soft text-on-info-soft" aria-hidden>
          <Send className="rtl-flip size-5" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-foreground">{t('integrationsPage.telegram.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('integrationsPage.telegram.subtitle')}</p>
        </div>
      </header>
      <ol className="flex flex-col gap-3">
        <Step n={1} title={t('integrationsPage.telegram.steps.bot.title')} done={botOk && editing !== 'bot'} active={!botOk || editing === 'bot'}>
          {botOk && editing !== 'bot' ? (
            <DoneLine
              action={
                <Button variant="ghost" size="sm" onClick={() => setEditing('bot')}>
                  {t('integrationsPage.telegram.steps.bot.replace')}
                </Button>
              }
            >
              <Trans i18nKey="integrationsPage.telegram.steps.bot.doneBody" values={{ bot, mask: c.tokenMasked }} components={{ bot: strong, mask: <span className="ltr-run font-mono" /> }} />
            </DoneLine>
          ) : (
            <BotForm
              error={c.lastError === 'invalid_token' ? t('integrationsPage.telegram.errors.invalid_token') : undefined}
              onCancel={editing === 'bot' ? () => setEditing(null) : undefined}
              onDone={(next) => {
                setEditing(null);
                refresh(next);
              }}
            />
          )}
        </Step>
        <Step n={2} title={t('integrationsPage.telegram.steps.channel.title')} done={channelOk && editing !== 'channel'} active={botOk && (!channelOk || editing === 'channel')}>
          {botOk &&
            (channelOk && editing !== 'channel' ? (
              <DoneLine
                action={
                  <Button variant="ghost" size="sm" onClick={() => setEditing('channel')}>
                    {t('integrationsPage.telegram.steps.channel.change')}
                  </Button>
                }
              >
                {t('integrationsPage.telegram.steps.channel.doneBody', { title: c.channel?.title ?? c.channel?.ref })}
              </DoneLine>
            ) : (
              <ChannelForm
                c={c}
                bot={bot}
                onCancel={editing === 'channel' && channelOk ? () => setEditing(null) : undefined}
                onDone={(next) => {
                  setEditing(null);
                  refresh(next);
                }}
              />
            ))}
        </Step>
        <Step n={3} title={t('integrationsPage.telegram.steps.owner.title')} done={ownerOk} active={botOk && !ownerOk}>
          {botOk &&
            (ownerOk ? (
              <DoneLine
                action={
                  <Button variant="ghost" size="sm" onClick={() => void newCode()}>
                    {t('integrationsPage.telegram.steps.owner.relink')}
                  </Button>
                }
              >
                {t('integrationsPage.telegram.steps.owner.doneBody', { name: c.ownerName ?? '' })}
              </DoneLine>
            ) : (
              <OwnerLink code={linkCode} onNewCode={() => void newCode()} />
            ))}
          {ownerOk && linkCode && <OwnerLink code={linkCode} onNewCode={() => void newCode()} />}
        </Step>
        <Step n={4} title={t('integrationsPage.telegram.steps.test.title')} done={false} active={botOk && ownerOk}>
          {botOk && <TestButton disabled={!ownerOk} onDone={refresh} />}
        </Step>
      </ol>
      {c.connected && (
        <div className="border-t border-border pt-4">
          <DisconnectButton refresh={refresh} />
        </div>
      )}
    </Card>
  );

  async function newCode() {
    try {
      setLinkCode(await api.telegram.linkCode());
    } catch (e) {
      toast({ tone: 'error', title: say(e, t('auth.errors.network')) });
    }
  }
}

function Step({ n, title, done, active, children }: { n: number; title: string; done: boolean; active: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <li className={cn('rounded-lg border p-4', active ? 'border-primary bg-surface' : 'border-border bg-surface-2')}>
      <div className="flex items-center gap-3">
        <span
          className={cn('grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold', done ? 'bg-success-soft text-on-success-soft' : active ? 'bg-primary text-on-primary' : 'bg-surface text-muted-foreground')}
          aria-hidden
        >
          {done ? <CheckCircle2 className="size-4" /> : n}
        </span>
        <h3 className={cn('font-semibold', active || done ? 'text-foreground' : 'text-muted-foreground')}>
          <span className="sr-only">{t('integrationsPage.telegram.step', { n })}: </span>
          {title}
          {done && <span className="sr-only"> ({t('integrationsPage.telegram.done')})</span>}
        </h3>
      </div>
      {children && <div className="mt-3 ps-10">{children}</div>}
    </li>
  );
}

function DoneLine({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <p>{children}</p>
      {action}
    </div>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft" role="alert">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

function BotForm({ error, onDone, onCancel }: { error?: string; onDone: (c: TelegramConnection) => void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const [token, setToken] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ token?: string; consent?: string }>({});
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const next = { token: token.trim() ? undefined : t('onboarding.connect.dialog.tokenRequired'), consent: consent ? undefined : t('onboarding.connect.dialog.consentRequired') };
    setErrors(next);
    if (next.token || next.consent) return;
    setLoading(true);
    try {
      const c = await api.telegram.connect(token, consent);
      setToken('');
      setConsent(false);
      toast({ tone: 'success', title: t('onboarding.connect.dialog.success') });
      onDone(c);
    } catch (e) {
      setErrors({ token: say(e, t('integrationsPage.telegram.connectFailed')) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {error && <Problem>{error}</Problem>}
      <ol className="flex list-inside list-disc flex-col gap-1.5 text-sm text-foreground">
        <li>
          <Trans i18nKey="integrationsPage.telegram.steps.bot.help1" components={{ code }} />
        </li>
        <li>{t('integrationsPage.telegram.steps.bot.help2')}</li>
        <li>{t('integrationsPage.telegram.steps.bot.help3')}</li>
      </ol>
      <Field label={t('onboarding.connect.dialog.token')} help={t('inboxPage.telegram.tokenHelp')} error={errors.token} required>
        {(a) => <PasswordInput {...a} value={token} autoComplete="off" spellCheck={false} onChange={(e) => setToken(e.target.value)} />}
      </Field>
      <div>
        <Checkbox label={t('onboarding.connect.dialog.consent')} checked={consent} onCheckedChange={setConsent} aria-invalid={errors.consent ? true : undefined} aria-describedby={errors.consent ? 'tg-consent' : undefined} />
        {errors.consent && (
          <p id="tg-consent" className="text-sm text-danger">
            {errors.consent}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button loading={loading} onClick={() => void submit()}>
          {t(loading ? 'onboarding.connect.dialog.submitting' : 'onboarding.connect.dialog.submit')}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </div>
  );
}

function ChannelForm({ c, bot, onDone, onCancel }: { c: TelegramConnection; bot: string; onDone: (c: TelegramConnection) => void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const [ref, setRef] = useState(c.channel?.ref && !c.channel.ref.startsWith('-100') ? c.channel.ref : '');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const known = c.lastError && c.lastError in (t('integrationsPage.telegram.errors', { returnObjects: true }) as Record<string, string>);
  const stateError = !error && c.channel && !c.channel.ok && known ? t(`integrationsPage.telegram.errors.${c.lastError}`) : undefined;

  const check = async (value: string) => {
    if (!value.trim()) {
      setError(t('integrationsPage.telegram.steps.channel.placeholder'));
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const next = await api.telegram.setChannel(value);
      toast({ tone: 'success', title: t('integrationsPage.telegram.steps.channel.ok') });
      onDone(next);
    } catch (e) {
      setError(say(e, t('auth.errors.network')));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {stateError && <Problem>{stateError}</Problem>}
      <ol className="flex list-inside list-disc flex-col gap-1.5 text-sm text-foreground">
        <li>{t('integrationsPage.telegram.steps.channel.help1')}</li>
        <li>
          <Trans i18nKey="integrationsPage.telegram.steps.channel.help2" values={{ bot }} components={{ bot: strong }} />
        </li>
        <li>{t('integrationsPage.telegram.steps.channel.help3')}</li>
      </ol>
      {c.detectedChannel && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-success-soft p-3 text-sm text-on-success-soft">
          <span>{t('integrationsPage.telegram.steps.channel.detected', { title: c.detectedChannel.title ?? c.detectedChannel.username ?? c.detectedChannel.id })}</span>
          <Button size="sm" loading={loading} onClick={() => void check(c.detectedChannel!.username ? `@${c.detectedChannel!.username}` : c.detectedChannel!.id)}>
            {t('integrationsPage.telegram.steps.channel.useDetected')}
          </Button>
        </div>
      )}
      <Field label={t('integrationsPage.telegram.steps.channel.label')} help={t('integrationsPage.telegram.steps.channel.privateHint')} error={error}>
        {(a) => <Input {...a} dir="ltr" value={ref} placeholder={t('integrationsPage.telegram.steps.channel.placeholder')} autoComplete="off" spellCheck={false} onChange={(e) => setRef(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void check(ref)} />}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" loading={loading} onClick={() => void check(ref)}>
          {t('integrationsPage.telegram.steps.channel.check')}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </div>
  );
}

function OwnerLink({ code: linkCode, onNewCode }: { code?: TelegramLinkCode; onNewCode: () => void }) {
  const { t } = useTranslation();
  if (!linkCode)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-muted-foreground">{t('integrationsPage.telegram.steps.owner.body')}</p>
        <Button variant="secondary" onClick={onNewCode}>
          {t('integrationsPage.telegram.steps.owner.getCode')}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-3">
      <Button asChild>
        <a href={linkCode.deepLink} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="size-4" aria-hidden />
          {t('integrationsPage.telegram.steps.owner.open')}
        </a>
      </Button>
      <p className="text-sm text-foreground">
        {t('integrationsPage.telegram.steps.owner.manual')} <code className="ltr-run rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono">/start {linkCode.code}</code>
      </p>
      <p className="text-sm text-muted-foreground">{t('integrationsPage.telegram.steps.owner.expires')}</p>
      <p className="text-sm text-muted-foreground" role="status">
        {t('integrationsPage.telegram.steps.owner.waiting')}
      </p>
    </div>
  );
}

function TestButton({ disabled, onDone }: { disabled: boolean; onDone: (c?: TelegramConnection) => void }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const run = async () => {
    setLoading(true);
    try {
      const r = await api.telegram.test();
      toast({ tone: 'success', title: t('integrationsPage.telegram.steps.test.sent') });
      onDone(r);
    } catch (e) {
      toast({ tone: 'error', title: say(e, t('auth.errors.network')) });
      onDone();
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted-foreground">{disabled ? t('integrationsPage.telegram.steps.test.needOwner') : t('integrationsPage.telegram.steps.test.body')}</p>
      <Button variant="secondary" loading={loading} disabled={disabled} onClick={() => void run()}>
        <Send className="rtl-flip size-4" aria-hidden />
        {t('integrationsPage.telegram.steps.test.button')}
      </Button>
    </div>
  );
}

function ReadySummary({ c, bot, onEdit, refresh }: { c: TelegramConnection; bot: string; onEdit: (s: 'bot' | 'channel') => void; refresh: (c?: TelegramConnection) => void }) {
  const { t } = useTranslation();
  return (
    <Card className="flex flex-col gap-4 border-success">
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-success-soft text-on-success-soft" aria-hidden>
          <CheckCircle2 className="size-5" />
        </span>
        <div className="min-w-48 flex-1">
          <h2 className="font-semibold text-foreground">{t('integrationsPage.telegram.readyTitle')}</h2>
          <p className="text-sm text-muted-foreground">
            <Trans i18nKey="integrationsPage.telegram.readyBody" values={{ bot, channel: c.channel?.title ?? c.channel?.ref, owner: c.ownerName ?? '' }} components={{ bot: strong }} />
          </p>
        </div>
      </div>
      <dl className="grid gap-3 rounded-md bg-surface-2 p-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">{t('inboxPage.telegram.token')}</dt>
          <dd className="ltr-run font-mono text-foreground">{c.tokenMasked}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('integrationsPage.telegram.steps.channel.label')}</dt>
          <dd className="text-foreground">{c.channel?.title ?? c.channel?.ref}</dd>
        </div>
      </dl>
      <TestButton disabled={false} onDone={refresh} />
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button variant="ghost" size="sm" onClick={() => onEdit('channel')}>
          {t('integrationsPage.telegram.steps.channel.change')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onEdit('bot')}>
          {t('integrationsPage.telegram.steps.bot.replace')}
        </Button>
        <DisconnectButton refresh={refresh} />
      </div>
    </Card>
  );
}

function DisconnectButton({ refresh }: { refresh: (c?: TelegramConnection) => void }) {
  const { t } = useTranslation();
  const disconnect = async () => {
    try {
      await api.telegram.disconnect();
      refresh({ connected: false });
      toast({ tone: 'info', title: t('integrationsPage.telegram.disconnected') });
    } catch (e) {
      toast({ tone: 'error', title: say(e, t('auth.errors.network')) });
    }
  };
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" size="sm">
          {t('integrationsPage.telegram.disconnect')}
        </Button>
      }
      title={t('integrationsPage.telegram.disconnectTitle')}
      description={t('integrationsPage.telegram.disconnectBody')}
      confirmLabel={t('integrationsPage.telegram.disconnect')}
      onConfirm={() => void disconnect()}
    />
  );
}
