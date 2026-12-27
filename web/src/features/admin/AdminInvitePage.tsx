import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { adminApi } from '@/api/admin';
import { ApiError } from '@/api/http';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { AuthHeading, FormAlert, PasswordStrengthHint, useErrorText } from '@/features/auth/parts';
import { resetSchema, type ResetValues } from '@/features/auth/schemas';

/** Opened from a one-time link. The token is after "#", so it never reaches a server log. */
export function AdminInvitePage() {
  const { t } = useTranslation();
  const err = useErrorText();
  const navigate = useNavigate();
  const [token] = useState(() => window.location.hash.slice(1));
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({ resolver: zodResolver(resetSchema), defaultValues: { password: '', confirm: '' }, mode: 'onTouched' });

  if (!token) {
    return (
      <>
        <AuthHeading title={t('admin.invite.title')} />
        <FormAlert>{t('admin.invite.missing')}</FormAlert>
      </>
    );
  }

  const onSubmit = async ({ password }: ResetValues) => {
    setFormError(null);
    try {
      await adminApi.acceptInvite(token, password);
      navigate('/admin', { replace: true });
    } catch (e) {
      setFormError(t(e instanceof ApiError && e.code === 'invalid_token' ? 'admin.invite.invalid' : 'auth.errors.network'));
    }
  };

  return (
    <>
      <AuthHeading title={t('admin.invite.title')} subtitle={t('admin.invite.subtitle')} />
      {formError && <FormAlert>{formError}</FormAlert>}
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Field label={t('auth.fields.newPassword')} help={t('auth.fields.passwordHelp')} error={err(errors.password?.message)} required>
            {(a) => <PasswordInput {...a} {...register('password')} autoComplete="new-password" />}
          </Field>
          <PasswordStrengthHint value={watch('password')} />
        </div>
        <Field label={t('auth.fields.confirmPassword')} error={err(errors.confirm?.message)} required>
          {(a) => <PasswordInput {...a} {...register('confirm')} autoComplete="new-password" />}
        </Field>
        <Button type="submit" size="lg" block loading={isSubmitting}>
          {t(isSubmitting ? 'admin.invite.submitting' : 'admin.invite.submit')}
        </Button>
      </form>
    </>
  );
}
