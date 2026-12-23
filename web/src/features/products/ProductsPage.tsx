import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { ImageOff, Package, Plus, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@/lib/format';
import { api } from '@/api/client';
import { useProducts } from '@/api/hooks';
import type { Product } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { errorText } from '@/features/style/shared';
import { ProductForm, emptyProduct, type ProductDraft, toInput } from './ProductForm';
import { checker, photoSrc } from './photo';

export function ProductsPage() {
  const { t } = useTranslation();
  const products = useProducts();
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('products.title')}
        description={t('products.description')}
        action={
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            {t('products.add')}
          </Button>
        }
      />
      <PrivacyNote />
      {products.isLoading ? (
        <SkeletonCard />
      ) : products.isError || !products.data ? (
        <ErrorState onRetry={() => void products.refetch()} />
      ) : products.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Package className="size-6" />}
            title={t('products.emptyTitle')}
            description={t('products.emptyBody')}
            action={
              <Button onClick={() => setAdding(true)}>
                <Plus className="size-4" aria-hidden />
                {t('products.addFirst')}
              </Button>
            }
          />
        </Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {products.data.map((p) => (
            <li key={p.id}>
              <ProductCard product={p} />
            </li>
          ))}
        </ul>
      )}
      <AddProductDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}

export function PrivacyNote() {
  const { t } = useTranslation();
  return (
    <div role="note" className="flex items-start gap-3 rounded-lg border border-border bg-info-soft p-4 text-on-info-soft">
      <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p>{t('products.privacy')}</p>
    </div>
  );
}

function ProductCard({ product }: { product: Product }) {
  const { t } = useTranslation();
  const lang = useLang();
  const cover = product.photos[0];
  const warnings = product.photos.filter((p) => p.quality.flags.length || p.cutoutStatus === 'failed').length;
  return (
    <Link to={`/app/products/${product.id}`} className="block rounded-xl outline-none focus-visible:ring-4 focus-visible:ring-ring">
      <Card className="flex h-full flex-col gap-3 transition-ui hover:border-border-strong">
        <div className="grid aspect-square place-items-center overflow-hidden rounded-lg border border-border" style={checker}>
          {cover ? <img src={photoSrc(cover)} alt="" className="size-full object-contain" /> : <ImageOff className="size-8 text-muted-foreground" aria-hidden />}
        </div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-semibold text-foreground">{product.name}</h2>
          {product.price != null && <span className="tabular font-semibold text-foreground">{formatCurrency(product.price, lang)}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={product.photos.length ? 'neutral' : 'warning'}>{t('products.photoCount', { count: product.photos.length })}</Badge>
          {product.category && <Badge tone="info">{product.category}</Badge>}
          {warnings > 0 && <Badge tone="warning">{t('products.needsAttention', { count: warnings })}</Badge>}
        </div>
      </Card>
    </Link>
  );
}

function AddProductDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<ProductDraft>(emptyProduct);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!draft.name.trim()) return;
    setBusy(true);
    try {
      const p = await api.products.create(toInput(draft));
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      onOpenChange(false);
      setDraft(emptyProduct);
      navigate(`/app/products/${p.id}`);
    } catch (e) {
      toast({ tone: 'error', title: errorText(e, t('products.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('products.addTitle')}
      description={t('products.addHelp')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} disabled={!draft.name.trim()} onClick={() => void save()}>
            {t('products.createAndPhotos')}
          </Button>
        </>
      }
    >
      <ProductForm value={draft} onChange={setDraft} />
    </Dialog>
  );
}
