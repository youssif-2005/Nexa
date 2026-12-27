import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Checkbox } from '@/components/ui/Checkbox';
import { Badge } from '@/components/ui/Badge';
import { ApiError, api } from '@/api/client';
import type { User } from '@/api/types';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';
import { useOnboarding } from '@/features/onboarding/store';
import { signupSchema, type SignupOutput, type SignupValues } from './schemas';
import { AuthHeading, FormAlert, PasswordStrengthHint, useErrorText } from './parts';

const planIds = ['free', 'pro', 'business'] as const;
type PlanParam = (typeof planIds)[number];

export function SignupPage() {
  const { t } = useTranslation();
  const err = useErrorText();
  const location = useLocation();
  const [params] = useSearchParams();
  const planParam = params.get('plan');
  const plan = planIds.includes(planParam as PlanParam) ? (planParam as PlanParam) : undefined;
  const { signIn, setOnboardingComplete } = useSessionStore();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues, unknown, SignupOutput>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: '', email: '', password: '', phone: '', terms: false },
    mode: 'onTouched',
  });
  const password = watch('password');

  // New accounts always start at onboarding; the route guards take it from here.
  const finish = (user: User) => {
    toast({ tone: 'success', title: t('auth.signup.success') });
    setOnboardingComplete(false);
    // A new account starts a fresh onboarding draft.
    useOnboarding.getState().reset();
    signIn(user.id);
  };

  const onSubmit = async (values: SignupOutput) => {
    setFormError(null);
    try {
      finish(await api.auth.signUp({ name: values.name, email: values.email, password: values.password, phone: values.phone || undefined, plan }));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'email_taken') setError('email', { message: 'emailTaken' }, { shouldFocus: true });
      else if (e instanceof ApiError && e.code === 'validation' && (e.details.fields as Record<string, string> | undefined)?.email)
        setError('email', { message: 'emailInvalid' }, { shouldFocus: true });
      else setFormError(e instanceof ApiError && e.code === 'signups_closed' ? e.message : t('auth.errors.network'));
    }
  };

  return (
    <>
      <AuthHeading title={t('auth.signup.title')} subtitle={t('auth.signup.subtitle')} />
      {plan && plan !== 'free' && (
        <Badge tone="primary" className="mb-6 whitespace-normal">
          {t('auth.signup.planNote', { plan: t(`marketing.pricing.plans.${plan}.name`) })}
        </Badge>
      )}
      {formError && <FormAlert>{formError}</FormAlert>}


      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
        <Field label={t('auth.fields.name')} error={err(errors.name?.message)} required>
          {(a) => <Input {...a} {...register('name')} autoComplete="name" placeholder={t('auth.placeholders.name')} />}
        </Field>

        <div className="flex flex-col gap-2">
          <Field label={t('auth.fields.email')} error={err(errors.email?.message)} required>
            {(a) => (
              <Input {...a} {...register('email')} type="email" dir="ltr" className="text-start" autoComplete="email" inputMode="email" placeholder={t('auth.placeholders.email')} />
            )}
          </Field>
          {errors.email?.message === 'emailTaken' && (
            <Link to="/login" state={location.state} className="w-fit rounded-sm text-sm font-semibold text-primary underline underline-offset-4">
              {t('auth.errors.emailTakenAction')}
            </Link>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <Field label={t('auth.fields.password')} help={t('auth.fields.passwordHelp')} error={err(errors.password?.message)} required>
            {(a) => <PasswordInput {...a} {...register('password')} autoComplete="new-password" />}
          </Field>
          <PasswordStrengthHint value={password} />
        </div>

        <Field label={t('auth.fields.phone')} help={t('auth.fields.phoneHelp')} error={err(errors.phone?.message)} optional>
          {(a) => (
            <Input {...a} {...register('phone')} type="tel" dir="ltr" className="text-start" autoComplete="tel-national" inputMode="tel" placeholder={t('auth.placeholders.phone')} />
          )}
        </Field>

        <Controller
          control={control}
          name="terms"
          render={({ field, fieldState }) => (
            <div>
              <Checkbox
                label={t('auth.signup.terms')}
                checked={field.value}
                onCheckedChange={(v) => {
                  field.onChange(v);
                  field.onBlur();
                }}
                aria-invalid={fieldState.error ? true : undefined}
                aria-describedby={fieldState.error ? 'terms-error' : undefined}
              />
              {fieldState.error && (
                <p id="terms-error" className="text-sm text-danger">
                  {err(fieldState.error.message)}
                </p>
              )}
            </div>
          )}
        />

        <Button type="submit" size="lg" block loading={isSubmitting}>
          {t(isSubmitting ? 'auth.signup.submitting' : 'auth.signup.submit')}
        </Button>
      </form>

      <p className="mt-8 text-center text-muted-foreground">
        {t('auth.signup.haveAccount')}{' '}
        <Link to="/login" state={location.state} className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline">
          {t('auth.signup.login')}
        </Link>
      </p>
    </>
  );
}
