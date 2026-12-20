import { useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { passwordScore, passwordStrength } from '@/lib/password';
import { Button } from '@/components/ui/Button';
import { toast } from '@/stores/toast';
import { api } from '@/api/client';
import type { User } from '@/api/types';

/** Translates a schema message key (auth.errors.*). */
export function useErrorText() {
  const { t } = useTranslation();
  return (key?: string) => (key ? t(`auth.errors.${key}`) : undefined);
}

export function AuthHeading({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="font-heading text-2xl font-bold text-foreground md:text-3xl">{title}</h1>
      {subtitle && <p className="mt-2 text-muted-foreground">{subtitle}</p>}
    </div>
  );
}

/** "Continue with Google" (mock). Calls onSuccess with the signed-in user. */
export function GoogleButton({ onSuccess, disabled }: { onSuccess: (user: User) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant="secondary"
      size="lg"
      block
      loading={loading}
      disabled={disabled}
      onClick={async () => {
        setLoading(true);
        try {
          onSuccess(await api.auth.signInWithGoogle());
        } catch {
          toast({ tone: 'error', title: t('auth.errors.formTitle'), description: t('auth.errors.network') });
          setLoading(false);
        }
      }}
    >
      {!loading && <img src="/google-logo.svg" alt="" className="size-5" />}
      {t(loading ? 'auth.googleLoading' : 'auth.google')}
    </Button>
  );
}

export function OrDivider() {
  const { t } = useTranslation();
  return (
    <div className="my-6 flex items-center gap-4 text-sm text-muted-foreground" role="separator" aria-label={t('auth.or')}>
      <span className="h-px flex-1 bg-border" />
      <span aria-hidden>{t('auth.or')}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/** Error summary at the top of a form. Announced when it appears. */
export function FormAlert({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="mb-6 flex items-start gap-3 rounded-md border border-danger bg-danger-soft p-4 text-on-danger-soft">
      <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div>
        <p className="font-semibold">{t('auth.errors.formTitle')}</p>
        <div className="mt-1 text-sm">{children}</div>
      </div>
    </div>
  );
}

const segmentTone = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-info', 'bg-success'];

/** Strength bars plus a text label (never color alone). */
export function PasswordStrengthHint({ value, id }: { value: string; id?: string }) {
  const { t } = useTranslation();
  if (!value) return null;
  const score = passwordScore(value);
  const level = passwordStrength(value);
  return (
    <div id={id} className="flex items-center gap-3">
      <div className="flex flex-1 gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn('h-1.5 flex-1 rounded-full', i <= Math.max(score, 1) ? segmentTone[score] : 'bg-surface-2')} />
        ))}
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t('auth.strength.label')}: <span className="font-semibold text-foreground">{t(`auth.strength.${level}`)}</span>
      </p>
    </div>
  );
}
