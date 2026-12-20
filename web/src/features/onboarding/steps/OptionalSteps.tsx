import { useState, type KeyboardEvent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Wallet, CheckCircle2, Eye, Lock, MessageCircle, Plus, Send, ShoppingCart, Trash2, Users, X } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { ApiError, api } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Checkbox } from '@/components/ui/Checkbox';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { Dialog } from '@/components/ui/Dialog';
import { FileUploader } from '@/components/ui/FileUploader';
import { toast } from '@/stores/toast';
import { StepShell, WizardFooter } from '../parts';
import { useOnboarding, type AudienceDraft } from '../store';

/** Footer for a skippable step: Back, Skip, Next. */
function useStepNav() {
  const { back, next } = useOnboarding();
  return { back, next: () => next(), skip: () => next({ skipped: true }) };
}

// ---------- Step 3: audience and goals ----------

export function AudienceStep() {
  const { t } = useTranslation();
  const { audience, setAudience } = useOnboarding();
  const nav = useStepNav();
  const [interest, setInterest] = useState('');
  const { control, handleSubmit, register, setError, formState: { errors } } = useForm<AudienceDraft>({ defaultValues: audience });

  const addInterest = () => {
    const v = interest.trim();
    if (v && !audience.interests.includes(v)) setAudience({ interests: [...audience.interests, v] });
    setInterest('');
  };
  const onInterestKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addInterest();
    }
  };

  const submit = handleSubmit((values) => {
    const min = values.ageMin ? Number(values.ageMin) : undefined;
    const max = values.ageMax ? Number(values.ageMax) : undefined;
    const badAge = (n?: number) => n !== undefined && (!Number.isInteger(n) || n < 13 || n > 99);
    let ok = true;
    if (badAge(min)) (setError('ageMin', { message: 'ageInvalid' }), (ok = false));
    if (badAge(max)) (setError('ageMax', { message: 'ageInvalid' }), (ok = false));
    if (ok && min !== undefined && max !== undefined && min > max) (setError('ageMax', { message: 'ageOrder' }), (ok = false));
    if (values.budget && !/^\d+$/.test(values.budget)) (setError('budget', { message: 'budgetInvalid' }), (ok = false));
    if (!ok) return;
    setAudience({ ...values, interests: audience.interests });
    nav.next();
  });
  const err = (k?: string) => (k ? t(`onboarding.audience.errors.${k}`) : undefined);

  return (
    <StepShell
      title={t('onboarding.audience.title')}
      subtitle={t('onboarding.audience.subtitle')}
      footer={<WizardFooter onBack={nav.back} onSkip={nav.skip} form="audience-form" />}
    >
      <form id="audience-form" noValidate onSubmit={submit} onChange={(e) => {
        const target = e.target as unknown as HTMLInputElement;
        if (target.name) setAudience({ [target.name]: target.value } as Partial<AudienceDraft>);
      }} className="flex flex-col gap-6">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-foreground">{t('onboarding.audience.age')}</legend>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('onboarding.audience.ageFrom')} error={err(errors.ageMin?.message)}>
              {(a) => <Input {...a} {...register('ageMin')} inputMode="numeric" dir="ltr" className="tabular text-start" />}
            </Field>
            <Field label={t('onboarding.audience.ageTo')} error={err(errors.ageMax?.message)}>
              {(a) => <Input {...a} {...register('ageMax')} inputMode="numeric" dir="ltr" className="tabular text-start" />}
            </Field>
          </div>
        </fieldset>

        <div className="flex flex-col gap-2">
          <Field label={t('onboarding.audience.interests')} help={t('onboarding.audience.interestsHelp')}>
            {(a) => (
              <div className="flex gap-2">
                <Input {...a} value={interest} dir="auto" placeholder={t('onboarding.audience.interestsPlaceholder')} onChange={(e) => setInterest(e.target.value)} onKeyDown={onInterestKey} />
                <Button variant="secondary" onClick={addInterest}>
                  <Plus className="size-4" aria-hidden />
                  {t('onboarding.audience.addInterest')}
                </Button>
              </div>
            )}
          </Field>
          {audience.interests.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {audience.interests.map((name) => (
                <li key={name} className="inline-flex items-center gap-1 rounded-full bg-primary-soft py-1 ps-3 pe-1 text-on-primary-soft">
                  <span dir="auto">{name}</span>
                  <button
                    type="button"
                    className="grid size-7 place-items-center rounded-full hover:bg-surface pointer-coarse:size-9"
                    aria-label={t('onboarding.audience.removeInterest', { name })}
                    onClick={() => setAudience({ interests: audience.interests.filter((i) => i !== name) })}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Field label={t('onboarding.audience.area')}>
          {(a) => <Input {...a} {...register('area')} dir="auto" placeholder={t('onboarding.audience.areaPlaceholder')} />}
        </Field>

        <Controller
          control={control}
          name="goal"
          render={({ field }) => (
            <ChoiceGroup
              variant="cards"
              legend={t('onboarding.audience.goal')}
              value={field.value}
              onChange={(v) => {
                field.onChange(v);
                setAudience({ goal: v as AudienceDraft['goal'] });
              }}
              options={[
                { value: 'sales', label: t('onboarding.audience.goals.sales'), icon: <ShoppingCart className="size-5" /> },
                { value: 'followers', label: t('onboarding.audience.goals.followers'), icon: <Users className="size-5" /> },
                { value: 'messages', label: t('onboarding.audience.goals.messages'), icon: <MessageCircle className="size-5" /> },
                { value: 'awareness', label: t('onboarding.audience.goals.awareness'), icon: <Eye className="size-5" /> },
              ]}
            />
          )}
        />

        <Field label={t('onboarding.audience.budget')} help={t('onboarding.audience.budgetHelp')} error={err(errors.budget?.message)} optional>
          {(a) => (
            <div className="relative">
              <Input {...a} {...register('budget')} inputMode="numeric" dir="ltr" className="tabular ps-11 text-start" />
              <Wallet className="pointer-events-none absolute start-3 top-3 size-5 text-muted-foreground" aria-hidden />
            </div>
          )}
        </Field>
      </form>
    </StepShell>
  );
}

// ---------- Step 4: competitors ----------

export function CompetitorsStep() {
  const { t } = useTranslation();
  const { competitors, setCompetitors } = useOnboarding();
  const nav = useStepNav();
  const update = (i: number, v: string) => setCompetitors(competitors.map((c, j) => (j === i ? v : c)));
  const filled = competitors.filter((c) => c.trim());

  return (
    <StepShell
      title={t('onboarding.competitors.title')}
      subtitle={t('onboarding.competitors.subtitle')}
      footer={
        <WizardFooter
          onBack={nav.back}
          onSkip={nav.skip}
          onNext={() => {
            setCompetitors(filled.length ? filled : ['', '']);
            if (filled.length) nav.next();
            else nav.skip();
          }}
        />
      }
    >
      <div className="flex flex-col gap-4">
        {competitors.map((c, i) => (
          <div key={i} className="flex items-end gap-2">
            <Field label={t('onboarding.competitors.label', { n: i + 1 })} className="flex-1">
              {(a) => <Input {...a} value={c} dir="auto" placeholder={t('onboarding.competitors.placeholder')} onChange={(e) => update(i, e.target.value)} />}
            </Field>
            {competitors.length > 1 && (
              <Button variant="ghost" size="icon" aria-label={t('onboarding.competitors.remove', { n: i + 1 })} onClick={() => setCompetitors(competitors.filter((_, j) => j !== i))}>
                <Trash2 className="size-5" aria-hidden />
              </Button>
            )}
          </div>
        ))}
        {competitors.length < 3 && (
          <Button variant="secondary" className="self-start" onClick={() => setCompetitors([...competitors, ''])}>
            <Plus className="size-4" aria-hidden />
            {t('onboarding.competitors.add')}
          </Button>
        )}
      </div>
    </StepShell>
  );
}

// ---------- Step 5: connect accounts ----------

function TelegramDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const setTelegram = useOnboarding((s) => s.setTelegram);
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
      const { botName } = await api.onboarding.connectTelegram(token);
      setTelegram({ connected: true, botName });
      toast({ tone: 'success', title: t('onboarding.connect.dialog.success') });
      setToken('');
      onOpenChange(false);
    } catch (e) {
      // The server says what went wrong (wrong token, bot already used elsewhere, Telegram unreachable).
      setErrors({ token: e instanceof ApiError && e.message && e.message !== e.code ? e.message : t('auth.errors.network') });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('onboarding.connect.dialog.title')}
      description={t('onboarding.connect.dialog.description')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button loading={loading} onClick={() => void submit()}>
            {t(loading ? 'onboarding.connect.dialog.submitting' : 'onboarding.connect.dialog.submit')}
          </Button>
        </>
      }
    >
      <ol className="mb-5 flex list-inside list-decimal flex-col gap-2 text-foreground marker:font-semibold">
        <li>
          <Trans i18nKey="onboarding.connect.dialog.step1" components={{ code: <code className="ltr-run rounded-sm bg-surface-2 px-1 font-mono text-sm" /> }} />
        </li>
        <li>{t('onboarding.connect.dialog.step2')}</li>
        <li>{t('onboarding.connect.dialog.step3')}</li>
      </ol>
      <div className="flex flex-col gap-4">
        <Field label={t('onboarding.connect.dialog.token')} help={t('onboarding.connect.dialog.tokenHelp')} error={errors.token} required>
          {(a) => <PasswordInput {...a} value={token} autoComplete="off" spellCheck={false} onChange={(e) => setToken(e.target.value)} />}
        </Field>
        <div>
          <Checkbox
            label={t('onboarding.connect.dialog.consent')}
            checked={consent}
            onCheckedChange={setConsent}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? 'tg-consent-error' : undefined}
          />
          {errors.consent && (
            <p id="tg-consent-error" className="text-sm text-danger">
              {errors.consent}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export function ConnectStep() {
  const { t } = useTranslation();
  const { telegram, setTelegram } = useOnboarding();
  const nav = useStepNav();
  const [open, setOpen] = useState(false);
  const soon = ['facebook', 'instagram', 'whatsapp'] as const;

  return (
    <StepShell
      title={t('onboarding.connect.title')}
      subtitle={t('onboarding.connect.subtitle')}
      footer={<WizardFooter onBack={nav.back} onSkip={telegram.connected ? undefined : nav.skip} onNext={telegram.connected ? nav.next : nav.skip} />}
    >
      <div className="flex flex-col gap-3">
        <Card className={cn('flex flex-wrap items-center gap-4 p-5', telegram.connected && 'border-success')}>
          <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-info-soft text-on-info-soft">
            <Send className="rtl-flip size-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-foreground">{t('onboarding.connect.telegram')}</p>
            <p className="text-sm text-muted-foreground">
              {telegram.connected ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <CheckCircle2 className="size-4" aria-hidden />
                  <span>
                    <Trans i18nKey="onboarding.connect.connected" values={{ bot: telegram.botName }} components={{ bot: <span className="ltr-run" /> }} />
                  </span>
                </span>
              ) : (
                t('onboarding.connect.telegramBody')
              )}
            </p>
          </div>
          {telegram.connected ? (
            <Button variant="secondary" onClick={() => setTelegram({ connected: false })}>
              {t('onboarding.connect.disconnect')}
            </Button>
          ) : (
            <Button onClick={() => setOpen(true)}>{t('onboarding.connect.connect')}</Button>
          )}
        </Card>
        {soon.map((id) => (
          <Card key={id} className="flex items-center gap-4 p-5 opacity-80">
            <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
              <Lock className="size-5" aria-hidden />
            </span>
            <p className="flex-1 font-semibold text-foreground">{t(`onboarding.connect.${id}`)}</p>
            <Badge>{t('onboarding.connect.soon')}</Badge>
          </Card>
        ))}
      </div>
      <TelegramDialog open={open} onOpenChange={setOpen} />
    </StepShell>
  );
}

// ---------- Step 6: upload data ----------

export function DataStep() {
  const { t } = useTranslation();
  const { files, setFiles } = useOnboarding();
  const nav = useStepNav();
  const ready = files.some((f) => f.status === 'ready');
  const busy = files.some((f) => f.status === 'uploading' || f.status === 'analyzing');

  const onFiles = (list: File[]) => {
    list.forEach(async (file) => {
      const tempId = `tmp_${Date.now()}_${file.name}`;
      setFiles((fs) => [...fs, { id: tempId, name: file.name, sizeBytes: file.size, kind: 'xlsx', status: 'uploading', uploadedAt: new Date().toISOString() }]);
      setTimeout(() => setFiles((fs) => fs.map((f) => (f.id === tempId ? { ...f, status: 'analyzing' } : f))), 900);
      try {
        const uploaded = await api.onboarding.uploadFile(file);
        setFiles((fs) => fs.map((f) => (f.id === tempId ? uploaded : f)));
      } catch {
        setFiles((fs) => fs.map((f) => (f.id === tempId ? { ...f, status: 'failed' } : f)));
      }
    });
  };

  return (
    <StepShell
      title={t('onboarding.data.title')}
      subtitle={t('onboarding.data.subtitle')}
      footer={<WizardFooter onBack={nav.back} onSkip={ready ? undefined : nav.skip} onNext={ready ? nav.next : nav.skip} nextDisabled={busy} nextLabel={t('onboarding.nav.finish')} />}
    >
      <FileUploader files={files} onFiles={onFiles} onRemove={(id) => setFiles((fs) => fs.filter((f) => f.id !== id))} />
      <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
        <Lock className="size-4 shrink-0" aria-hidden />
        {t('onboarding.data.privacy')}
      </p>
    </StepShell>
  );
}
