import { Link } from 'react-router-dom';
import { CloudCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Logo } from '@/components/layout/Logo';
import { Stepper } from '@/components/ui/Stepper';
import { Button } from '@/components/ui/Button';
import { SettingsButtons } from '@/features/marketing/MarketingLayout';
import { useSessionStore } from '@/stores/session';
import { REQUIRED_STEPS, STEPS, useOnboarding } from './store';
import { BusinessStep } from './steps/BusinessStep';
import { IdentityStep } from './steps/IdentityStep';
import { AudienceStep, CompetitorsStep, ConnectStep, DataStep } from './steps/OptionalSteps';
import { DoneStep } from './steps/DoneStep';

const stepComponents = {
  business: BusinessStep,
  identity: IdentityStep,
  audience: AudienceStep,
  competitors: CompetitorsStep,
  connect: ConnectStep,
  data: DataStep,
  done: DoneStep,
};

/** Focused full-screen wizard (no app sidebar). Progress is saved, so it resumes where the user stopped. */
export function OnboardingPage() {
  const { t } = useTranslation();
  const step = useOnboarding((s) => s.step);
  const onboardingComplete = useSessionStore((s) => s.onboardingComplete);
  const id = STEPS[step];
  const Current = stepComponents[id];

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-[var(--topbar-height)] max-w-[var(--content-site)] items-center gap-3 px-4 sm:px-6">
          <Logo to="/" />
          <span className="ms-2 hidden items-center gap-1.5 text-sm text-muted-foreground md:inline-flex">
            <CloudCheck className="size-4" aria-hidden />
            {t('onboarding.savedNote')}
          </span>
          <div className="ms-auto flex items-center gap-1">
            <div className="hidden items-center gap-1 sm:flex">
              <SettingsButtons />
            </div>
            {onboardingComplete && id !== 'done' && (
              <Button asChild variant="ghost" size="sm">
                <Link to="/app">{t('onboarding.exit')}</Link>
              </Button>
            )}
          </div>
        </div>
        <div className="mx-auto max-w-[960px] px-4 pb-4 sm:px-6">
          <Stepper
            current={step}
            steps={STEPS.map((s) => ({ id: s, label: t(`onboarding.steps.${s}`), optional: s !== 'done' && !REQUIRED_STEPS.includes(s) }))}
          />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <Current key={id} />
      </main>
    </div>
  );
}
