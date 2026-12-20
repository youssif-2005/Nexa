import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Briefcase, Coffee, Package, Pill, ShoppingBag, Store, UtensilsCrossed, Wrench, Boxes } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { StepShell, WizardFooter } from '../parts';
import { useOnboarding, type BusinessDraft } from '../store';

const types = ['cafe', 'restaurant', 'pharmacy', 'online_store', 'services', 'other'] as const;
const typeIcons = { cafe: Coffee, restaurant: UtensilsCrossed, pharmacy: Pill, online_store: ShoppingBag, services: Briefcase, other: Store };
const offeringIcons = { products: Package, services: Wrench, both: Boxes };

const schema = z.object({
  name: z.string().trim().min(1, 'nameRequired'),
  type: z.string().min(1, 'typeRequired'),
  description: z.string().trim().min(1, 'descriptionRequired').min(10, 'descriptionShort'),
  city: z.string().trim().min(1, 'cityRequired'),
  offering: z.string().min(1, 'offeringRequired'),
  website: z
    .string()
    .trim()
    .refine((v) => v === '' || /^https?:\/\/\S+\.\S+/.test(v), 'websiteInvalid'),
});

export function BusinessStep() {
  const { t } = useTranslation();
  const { business, setBusiness, next } = useOnboarding();
  const err = (key?: string) => (key ? t(`onboarding.business.errors.${key}`) : undefined);
  const { register, control, handleSubmit, watch, formState } = useForm<BusinessDraft>({
    resolver: zodResolver(schema) as never,
    defaultValues: business,
    mode: 'onTouched',
  });
  const { errors } = formState;

  // Save every change to the draft, so a refresh keeps half-filled answers.
  useEffect(() => {
    const sub = watch((values) => setBusiness(values as Partial<BusinessDraft>));
    return () => sub.unsubscribe();
  }, [watch, setBusiness]);

  return (
    <StepShell
      title={t('onboarding.business.title')}
      subtitle={t('onboarding.business.subtitle')}
      footer={<WizardFooter form="business-form" />}
    >
      <form
        id="business-form"
        noValidate
        className="flex flex-col gap-6"
        onSubmit={handleSubmit((values) => {
          setBusiness(values);
          next();
        })}
      >
        <Field label={t('onboarding.business.name')} error={err(errors.name?.message)} required>
          {(a) => <Input {...a} {...register('name')} autoComplete="organization" placeholder={t('onboarding.business.namePlaceholder')} dir="auto" />}
        </Field>

        <Controller
          control={control}
          name="type"
          render={({ field, fieldState }) => (
            <ChoiceGroup
              variant="cards"
              columns={3}
              legend={t('onboarding.business.type')}
              value={field.value}
              onChange={field.onChange}
              error={err(fieldState.error?.message)}
              options={types.map((id) => {
                const Icon = typeIcons[id];
                return { value: id, label: t(`onboarding.business.types.${id}`), icon: <Icon className="size-5" /> };
              })}
            />
          )}
        />

        <Field label={t('onboarding.business.description')} help={t('onboarding.business.descriptionHelp')} error={err(errors.description?.message)} required>
          {(a) => <Textarea {...a} {...register('description')} rows={3} placeholder={t('onboarding.business.descriptionPlaceholder')} dir="auto" />}
        </Field>

        <Field label={t('onboarding.business.city')} error={err(errors.city?.message)} required>
          {(a) => <Input {...a} {...register('city')} autoComplete="address-level2" placeholder={t('onboarding.business.cityPlaceholder')} dir="auto" />}
        </Field>

        <Controller
          control={control}
          name="offering"
          render={({ field, fieldState }) => (
            <ChoiceGroup
              legend={t('onboarding.business.offering')}
              value={field.value}
              onChange={field.onChange}
              error={err(fieldState.error?.message)}
              options={(['products', 'services', 'both'] as const).map((id) => {
                const Icon = offeringIcons[id];
                return { value: id, label: t(`onboarding.business.offerings.${id}`), icon: <Icon className="size-4" /> };
              })}
            />
          )}
        />

        <Field label={t('onboarding.business.website')} error={err(errors.website?.message)} optional>
          {(a) => (
            <Input {...a} {...register('website')} type="url" inputMode="url" dir="ltr" className="text-start" autoComplete="url" placeholder={t('onboarding.business.websitePlaceholder')} />
          )}
        </Field>
      </form>
    </StepShell>
  );
}
