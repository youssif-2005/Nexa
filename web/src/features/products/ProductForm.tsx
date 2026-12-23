import { useTranslation } from 'react-i18next';
import type { ProductInput } from '@/api/types';
import { Field } from '@/components/ui/Field';
import { Input, Textarea } from '@/components/ui/Input';

export interface ProductDraft {
  name: string;
  description: string;
  /** Kept as typed text; empty means no price (never invented). */
  price: string;
  category: string;
  notes: string;
}

export const emptyProduct: ProductDraft = { name: '', description: '', price: '', category: '', notes: '' };

export function toDraft(p: ProductInput & { price?: number | null }): ProductDraft {
  return { name: p.name, description: p.description ?? '', price: p.price == null ? '' : String(p.price), category: p.category ?? '', notes: p.notes ?? '' };
}

export function toInput(d: ProductDraft): ProductInput {
  const price = d.price.trim() === '' ? null : Number(d.price);
  return { name: d.name.trim(), description: d.description.trim(), price: price != null && Number.isFinite(price) ? price : null, category: d.category.trim(), notes: d.notes.trim() };
}

export function ProductForm({ value, onChange }: { value: ProductDraft; onChange: (v: ProductDraft) => void }) {
  const { t } = useTranslation();
  const set = (k: keyof ProductDraft, v: string) => onChange({ ...value, [k]: v });
  const badPrice = value.price.trim() !== '' && !(Number(value.price) >= 0);
  return (
    <div className="flex flex-col gap-4">
      <Field label={t('products.fields.name')} required>
        {(a) => <Input {...a} maxLength={120} value={value.name} onChange={(e) => set('name', e.target.value)} />}
      </Field>
      <Field label={t('products.fields.description')} optional help={t('products.fields.descriptionHelp')}>
        {(a) => <Textarea {...a} rows={2} maxLength={500} value={value.description} onChange={(e) => set('description', e.target.value)} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('products.fields.price')} optional help={t('products.fields.priceHelp')} error={badPrice ? t('products.errors.price') : undefined}>
          {(a) => <Input {...a} dir="ltr" inputMode="decimal" maxLength={12} value={value.price} onChange={(e) => set('price', e.target.value.replace(/[^0-9.]/g, ''))} />}
        </Field>
        <Field label={t('products.fields.category')} optional>
          {(a) => <Input {...a} maxLength={60} value={value.category} onChange={(e) => set('category', e.target.value)} />}
        </Field>
      </div>
      <Field label={t('products.fields.notes')} optional help={t('products.fields.notesHelp')}>
        {(a) => <Textarea {...a} rows={2} maxLength={500} value={value.notes} onChange={(e) => set('notes', e.target.value)} />}
      </Field>
    </div>
  );
}
