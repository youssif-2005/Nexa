import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarPlus, Download, FilePlus2, MoreHorizontal, PenLine, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import type { GeneratedImage } from '@/api/types';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { Button } from '@/components/ui/Button';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownSeparator, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { ScheduleDialog } from '@/features/content/parts';
import { ImageArt, downloadPng, ratioClass } from './ImageArt';

/** The image itself, always inside a BrandSurface (customer colors stay in previews). */
export function ImageThumb({ image, className, svgRef }: { image: GeneratedImage; className?: string; svgRef?: React.Ref<SVGSVGElement> }) {
  return (
    <BrandSurface colors={image.colors} className={cn('overflow-hidden', ratioClass[image.ratio], className)}>
      <ImageArt ref={svgRef} image={image} className="block size-full" />
    </BrandSurface>
  );
}

interface ImageCardProps {
  image: GeneratedImage;
  label: string;
  regenerating?: boolean;
  onRegenerate?: () => void;
  onEditPrompt: () => void;
  onRemove?: () => void;
  showDate?: boolean;
}

/** One image with its actions: download, add to post, and more (edit prompt, schedule, regenerate or delete). */
export function ImageCard({ image, label, regenerating, onRegenerate, onEditPrompt, onRemove, showDate }: ImageCardProps) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const svgRef = useRef<SVGSVGElement>(null);
  const [scheduling, setScheduling] = useState(false);
  const titleId = `img-${image.id}`;

  const download = async () => {
    if (!svgRef.current) return;
    try {
      await downloadPng(svgRef.current, image, `nexa-${image.ratio}-${image.id}.png`);
      toast({ tone: 'success', title: t('images.results.downloaded') });
    } catch {
      toast({ tone: 'error', title: t('states.aiFailedTitle') });
    }
  };

  return (
    <article aria-labelledby={titleId} aria-busy={regenerating || undefined} className="flex break-inside-avoid flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
      <div className="relative">
        <ImageThumb image={image} svgRef={svgRef} />
        {regenerating && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/85" role="status">
            <Sparkles className="size-6 animate-pulse text-accent-text motion-reduce:animate-none" aria-hidden />
            <span className="px-2 text-center text-sm font-medium text-foreground">{t('images.results.regenerating')}</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 id={titleId} className="sr-only">
              {label}
            </h3>
            <p dir="auto" className="line-clamp-2 text-sm text-foreground">
              {image.prompt}
            </p>
            {showDate && <p className="mt-0.5 text-sm text-muted-foreground">{t('images.library.made', { date: formatDate(image.createdAt, lang, { day: 'numeric', month: 'short' }) })}</p>}
          </div>
          <DropdownMenu>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('images.results.actions', { name: label })} disabled={regenerating}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownItem onSelect={onEditPrompt}>
                <PenLine className="size-4" aria-hidden />
                {t('images.results.editPrompt')}
              </DropdownItem>
              <DropdownItem onSelect={() => setScheduling(true)}>
                <CalendarPlus className="size-4" aria-hidden />
                {t('images.results.schedule')}
              </DropdownItem>
              {onRegenerate && (
                <DropdownItem onSelect={onRegenerate}>
                  <RefreshCw className="size-4" aria-hidden />
                  {t('images.results.regenerate')}
                </DropdownItem>
              )}
              {onRemove && (
                <>
                  <DropdownSeparator />
                  <DropdownItem destructive onSelect={onRemove}>
                    <Trash2 className="size-4" aria-hidden />
                    {t('images.library.remove')}
                  </DropdownItem>
                </>
              )}
            </DropdownContent>
          </DropdownMenu>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" disabled={regenerating} onClick={() => void download()} aria-describedby={titleId}>
            <Download className="size-4" aria-hidden />
            {t('images.results.download')}
          </Button>
          <Button variant="ghost" size="sm" disabled={regenerating} onClick={() => navigate('/app/content', { state: { imageId: image.id } })} aria-describedby={titleId}>
            <FilePlus2 className="size-4" aria-hidden />
            {t('images.results.addToPost')}
          </Button>
        </div>
      </div>
      <ScheduleDialog open={scheduling} onOpenChange={setScheduling} caption="" image={`image:${image.id}`} imagePreview={<ImageThumb image={image} />} />
    </article>
  );
}

/** Same footprint as an image card while images are being made, so the grid does not jump. */
export function ImageSkeleton({ ratio, label, stage }: { ratio: GeneratedImage['ratio']; label: string; stage: string }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-sm" aria-label={label}>
      <div className={cn('relative', ratioClass[ratio])}>
        <Skeleton className="absolute inset-0 rounded-none" />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-2">
          <Sparkles className="size-6 animate-pulse text-accent-text motion-reduce:animate-none" aria-hidden />
          <span className="text-center text-sm font-medium text-foreground">{stage}</span>
        </div>
      </div>
      <div className="flex flex-col gap-2 p-3">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-9 w-1/2" />
      </div>
    </div>
  );
}
