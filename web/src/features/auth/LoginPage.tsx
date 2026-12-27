import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, api } from '@/api/client';
import type { User } from '@/api/types';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';
import { loginSchema, type LoginValues } from './schemas';
import { AuthHeading, FormAlert, useErrorText } from './parts';

export function LoginPage() {
  const { t } = useTranslation();
  const err = useErrorText();
  const location = useLocation();
  const navigate = useNavigate();
  const { signIn, setOnboardingComplete } = useSessionStore();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
    mode: 'onTouched',
  });

  // RedirectIfAuthed then sends the user back to the page they wanted (or /app); an account
  // that has not finished the required onboarding steps goes to /onboarding.
  const finish = (user: User) => {
    toast({ tone: 'success', title: t('auth.login.success', { name: user.name }) });
    setOnboardingComplete(user.onboardingComplete ?? true);
    signIn(user.id);
  };

  const onSubmit = async (values: LoginValues) => {
    setFormError(null);
    try {
      finish(await api.auth.signIn(values.email, values.password));
    } catch (e) {
      // Keep the email, clear only the password.
      setValue('password', '');
      setFocus('password');
      if (e instanceof ApiError && e.code === 'workspace_suspended') return setFormError(e.message);
      setFormError(t(e instanceof ApiError && e.code === 'invalid_credentials' ? 'auth.errors.invalidCredentials' : 'auth.errors.network'));
    }
  };

  return (
    <>
      <AuthHeading title={t('auth.login.title')} subtitle={t('auth.login.subtitle')} />
      {formError && <FormAlert>{formError}</FormAlert>}


      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
        <Field label={t('auth.fields.email')} error={err(errors.email?.message)} required>
          {(a) => (
            <Input {...a} {...register('email')} type="email" dir="ltr" className="text-start" autoComplete="email" inputMode="email" placeholder={t('auth.placeholders.email')} />
          )}
        </Field>

        <div className="flex flex-col gap-2">
          <Field label={t('auth.fields.password')} error={err(errors.password?.message)} required>
            {(a) => <PasswordInput {...a} {...register('password')} autoComplete="current-password" />}
          </Field>
          <Link
            to="/forgot-password"
            onClick={(e) => {
              // Carry over the email typed so far (read at click time).
              e.preventDefault();
              navigate('/forgot-password', { state: { email: getValues('email') } });
            }}
            className="w-fit self-end rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            {t('auth.login.forgot')}
          </Link>
        </div>

        <Button type="submit" size="lg" block loading={isSubmitting}>
          {t(isSubmitting ? 'auth.login.submitting' : 'auth.login.submit')}
        </Button>
      </form>

      <p className="mt-8 text-center text-muted-foreground">
        {t('auth.login.noAccount')}{' '}
        <Link to="/signup" state={location.state} className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline">
          {t('auth.login.signup')}
        </Link>
      </p>
    </>
  );
}
