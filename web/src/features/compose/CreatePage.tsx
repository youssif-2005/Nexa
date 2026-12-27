import { useState } from 'react';
import { ArrowLeft, ArrowRight, PenLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Stepper } from '@/components/ui/Stepper';
import { DoneView, FinishButtons, IdeaChips, IdeaField, ImageChoices, PostPreview, ProductTiles, StartOver, TextBox, TextChoices, WhenChoices, WorkError, WriteButton, useComposePage } from './parts';
import { progress, useComposer } from './composer';

/** Takes in what the owner came with (a product, a picture, a day), then opens the page on the step that is next. */
export function CreatePage() {
  useComposePage();
  const draftId = useComposer((s) => s.draftId);
  return <Create key={draftId} />;
}

const steps = ['idea', 'text', 'image', 'when'] as const;

/** A post in four numbered steps: the idea, the words, the picture, the time. */
function Create() {
  const { t } = useTranslation();
  const s = useComposer();
  const p = progress(s);
  const [at, setAt] = useState(() => (p.image && p.text ? 3 : p.text ? 2 : 0));
  if (s.result) return <DoneView />;
  const step = steps[at];
  const copy = step === 'text' && !s.variants.length && s.writing !== 'busy' ? 'textOwn' : step;
  const next = () => setAt((n) => Math.min(n + 1, 3));
  return (
    <div className="grid grid-cols-1 items-start gap-8 max-lg:flex-1 max-lg:items-stretch lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex flex-col gap-8">
        <Stepper steps={steps.map((id) => ({ id, label: t(`main.steps.${id}`) }))} current={at} />
        <section key={step} className="animate-step flex flex-col gap-6" aria-labelledby="step-title">
          <div>
            <h1 id="step-title" className="text-2xl font-bold text-foreground">
              {t(`main.stepsCopy.${copy}.title`)}
            </h1>
            <p className="mt-1 text-muted-foreground">{t(`main.stepsCopy.${copy}.body`)}</p>
          </div>
          {step === 'idea' && (
            <>
              <ProductTiles />
              <IdeaField />
              <IdeaChips />
            </>
          )}
          {step === 'text' && (
            <>
              <WorkError text={s.textError} />
              <TextChoices />
              <TextBox />
            </>
          )}
          {step === 'image' && <ImageChoices />}
          {step === 'when' && <WhenChoices />}
        </section>
        <div data-step-bar className="sticky bottom-0 max-lg:mt-auto z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-background px-4 py-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
          {at > 0 && (
            <Button variant="ghost" onClick={() => setAt(at - 1)}>
              <ArrowRight className="size-4 ltr:rotate-180" aria-hidden />
              {t('common.back')}
            </Button>
          )}
          <StartOver className="max-sm:hidden" />
          <div className="ms-auto flex flex-wrap gap-2">
            {step === 'idea' && (
              <>
                <Button variant="ghost" onClick={next}>
                  <PenLine className="size-4" aria-hidden />
                  {t('main.compose.writeMyself')}
                </Button>
                <WriteButton onDone={next} />
              </>
            )}
            {step === 'text' && s.variants.length > 0 && <WriteButton again />}
            {(step === 'text' || step === 'image') && (
              <Button disabled={step === 'text' ? !p.text : !p.image} onClick={next}>
                {t('common.next')}
                <ArrowLeft className="size-4 ltr:rotate-180" aria-hidden />
              </Button>
            )}
          </div>
          {step === 'when' && <FinishButtons className="w-full sm:ms-auto sm:w-auto" />}
        </div>
      </div>
      <aside className="sticky top-6 hidden lg:block">
        <p className="mb-3 text-sm font-medium text-muted-foreground">{t('main.compose.preview')}</p>
        <PostPreview />
      </aside>
    </div>
  );
}
