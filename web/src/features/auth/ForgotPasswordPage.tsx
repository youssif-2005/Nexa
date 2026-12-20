import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, api } from '@/api/client';
import { toast } from '@/stores/toast';
import { forgotSchema, resetSchema, type ForgotValues, type ResetValues } from './schemas';
import { AuthHeading, FormAlert, PasswordStrengthHint, useErrorText } from './parts';

type Step = 'request' | 'sent' | 'reset' | 'done';

function BackToLogin() {
  const { t } = useTranslation();
  return (
    <Link to="/login" className="mt-8 inline-flex items-center gap-2 rounded-sm font-semibold text-primary underline-offset-4 hover:underline">
      <ArrowLeft className="rtl-flip size-4" aria-hidden />
      {t('auth.forgot.back')}
    </Link>
  );
}

/** Centered status block for the "sent" and "done" steps. Focused on arrival so screen readers announce it. */
function StatusBlock({ icon, title, body, children }: { icon: React.ReactNode; title: string; body: string; children: React.ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="flex flex-col items-start">
      <span className="mb-6 grid size-14 place-items-center rounded-full bg-success-soft text-on-success-soft" aria-hidden>
        {icon}
      </span>
      <h1 ref={ref} tabIndex={-1} className="font-heading text-2xl font-bold text-foreground outline-none md:text-3xl">
        {title}
      </h1>
      <p className="mt-2 text-muted-foreground">{body}</p>
      <div className="mt-8 flex w-full flex-col gap-3">{children}</div>
    </div>
  );
}

function RequestStep({ defaultEmail, onSent }: { defaultEmail: string; onSent: (email: string) => void }) {
  const { t } = useTranslation();
  const err = useErrorText();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({ resolver: zodResolver(forgotSchema), defaultValues: { email: defaultEmail }, mode: 'onTouched' });

  return (
    <>
      <AuthHeading title={t('auth.forgot.title')} subtitle={t('auth.forgot.subtitle')} />
      {formError && <FormAlert>{formError}</FormAlert>}
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={handleSubmit(async ({ email }) => {
          setFormError(null);
          try {
            await api.auth.requestPasswordReset(email);
            onSent(email);
          } catch {
            setFormError(t('auth.errors.network'));
          }
        })}
      >
        <Field label={t('auth.fields.email')} error={err(errors.email?.message)} required>
          {(a) => (
            <Input {...a} {...register('email')} type="email" dir="ltr" className="text-start" autoComplete="email" inputMode="email" placeholder={t('auth.placeholders.email')} />
          )}
        </Field>
        <Button type="submit" size="lg" block loading={isSubmitting}>
          {t(isSubmitting ? 'auth.forgot.submitting' : 'auth.forgot.submit')}
        </Button>
      </form>
      <BackToLogin />
    </>
  );
}

function ResetStep({ token, onDone }: { token: string; onDone: () => void }) {
  const { t } = useTranslation();
  const err = useErrorText();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({ resolver: zodResolver(resetSchema), defaultValues: { password: '', confirm: '' }, mode: 'onTouched' });

  return (
    <>
      <AuthHeading title={t('auth.forgot.resetTitle')} subtitle={t('auth.forgot.resetSubtitle')} />
      {formError && <FormAlert>{formError}</FormAlert>}
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={handleSubmit(async ({ password }) => {
          setFormError(null);
          try {
            await api.auth.resetPassword(token, password);
            onDone();
          } catch (e) {
            setFormError(t(e instanceof ApiError && e.code === 'invalid_token' ? 'auth.forgot.invalidLink' : 'auth.errors.network'));
          }
        })}
      >
        <div className="flex flex-col gap-2">
          <Field label={t('auth.fields.newPassword')} help={t('auth.fields.passwordHelp')} error={err(errors.password?.message)} required>
            {(a) => <PasswordInput {...a} {...register('password')} autoFocus autoComplete="new-password" />}
          </Field>
          <PasswordStrengthHint value={watch('password')} />
        </div>
        <Field label={t('auth.fields.confirmPassword')} error={err(errors.confirm?.message)} required>
          {(a) => <PasswordInput {...a} {...register('confirm')} autoComplete="new-password" />}
        </Field>
        <Button type="submit" size="lg" block loading={isSubmitting}>
          {t(isSubmitting ? 'auth.forgot.resetSubmitting' : 'auth.forgot.resetSubmit')}
        </Button>
      </form>
    </>
  );
}

/** Forgot / reset password: request link, check email, open the link (?token=...), set new password, done. */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const initialEmail = (location.state as { email?: string } | null)?.email ?? '';
  const [step, setStep] = useState<Step>(token ? 'reset' : 'request');
  const [email, setEmail] = useState(initialEmail);
  const [resending, setResending] = useState(false);

  if (step === 'sent')
    return (
      <>
        <StatusBlock icon={<MailCheck className="size-7" />} title={t('auth.forgot.sentTitle')} body={t('auth.forgot.sentBody', { email })}>
          <p className="text-sm text-muted-foreground">{t('auth.forgot.demoNote')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={resending}
              onClick={async () => {
                setResending(true);
                await api.auth.requestPasswordReset(email);
                setResending(false);
                toast({ tone: 'success', title: t('auth.forgot.resent') });
              }}
            >
              {t('auth.forgot.resend')}
            </Button>
            <Button variant="ghost" onClick={() => setStep('request')}>
              {t('auth.forgot.changeEmail')}
            </Button>
          </div>
        </StatusBlock>
        <BackToLogin />
      </>
    );

  if (step === 'reset') return <ResetStep token={token} onDone={() => setStep('done')} />;

  if (step === 'done')
    return (
      <StatusBlock icon={<CheckCircle2 className="size-7" />} title={t('auth.forgot.doneTitle')} body={t('auth.forgot.doneBody')}>
        <Button asChild size="lg" block>
          <Link to="/login">{t('auth.forgot.doneCta')}</Link>
        </Button>
      </StatusBlock>
    );

  return (
    <RequestStep
      defaultEmail={email}
      onSent={(value) => {
        setEmail(value);
        setStep('sent');
      }}
    />
  );
}
