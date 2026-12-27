import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { adminApi, useAdminMe } from '@/api/admin';
import { ApiError } from '@/api/http';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { AuthHeading, FormAlert, useErrorText } from '@/features/auth/parts';
import { loginSchema, type LoginValues } from '@/features/auth/schemas';

export function AdminLoginPage() {
  const { t } = useTranslation();
  const err = useErrorText();
  const { data: me } = useAdminMe();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' }, mode: 'onTouched' });

  if (me) return <Navigate to={from ?? '/admin'} replace />;

  const onSubmit = async ({ email, password }: LoginValues) => {
    setFormError(null);
    try {
      await adminApi.signIn(email, password);
    } catch (e) {
      setValue('password', '');
      setFocus('password');
      const code = e instanceof ApiError ? e.code : 'network';
      setFormError(t(code === 'invalid_credentials' ? 'auth.errors.invalidCredentials' : code === 'rate_limited' ? 'admin.login.rate' : 'auth.errors.network'));
    }
  };

  return (
    <>
      <AuthHeading title={t('admin.login.title')} subtitle={t('admin.login.subtitle')} />
      {formError && <FormAlert>{formError}</FormAlert>}
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
        <Field label={t('auth.fields.email')} error={err(errors.email?.message)} required>
          {(a) => <Input {...a} {...register('email')} type="email" dir="ltr" className="text-start" autoComplete="username" inputMode="email" />}
        </Field>
        <Field label={t('auth.fields.password')} error={err(errors.password?.message)} required>
          {(a) => <PasswordInput {...a} {...register('password')} autoComplete="current-password" />}
        </Field>
        <Button type="submit" size="lg" block loading={isSubmitting}>
          {t(isSubmitting ? 'admin.login.submitting' : 'admin.login.submit')}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">{t('admin.login.forgot')}</p>
    </>
  );
}
