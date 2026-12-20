import { useRef, useState, type DragEvent } from 'react';
import { CheckCircle2, FileSpreadsheet, FileText, Loader2, UploadCloud, X, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber, type Lang } from '@/lib/format';
import type { UploadedFile } from '@/api/types';
import { Button } from './Button';

const ACCEPT = ['.xlsx', '.xls', '.csv', '.docx'];
const MAX_MB = 10;

interface FileUploaderProps {
  files: UploadedFile[];
  onFiles: (files: File[]) => void;
  onRemove?: (id: string) => void;
}

export function FileUploader({ files, onFiles, onRemove }: FileUploaderProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = (list: FileList | null) => {
    if (!list?.length) return;
    const all = Array.from(list);
    const bad = all.find((f) => !ACCEPT.some((ext) => f.name.toLowerCase().endsWith(ext)));
    if (bad) return setError(t('upload.unsupported'));
    if (all.some((f) => f.size > MAX_MB * 1024 * 1024)) return setError(t('upload.tooLarge', { size: MAX_MB }));
    setError(null);
    onFiles(all);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    accept(e.dataTransfer.files);
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'transition-ui flex flex-col items-center rounded-lg border-2 border-dashed px-6 py-8 text-center',
          dragging ? 'border-primary bg-primary-soft' : error ? 'border-danger bg-danger-soft' : 'border-border-strong bg-surface',
        )}
      >
        <UploadCloud className="mb-3 size-8 text-primary" aria-hidden />
        <p className="font-semibold text-foreground">{t('upload.title')}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t('upload.hint', { size: MAX_MB })}</p>
        <Button variant="secondary" size="sm" className="mt-4" onClick={() => inputRef.current?.click()}>
          {t('upload.browse')}
        </Button>
        <input ref={inputRef} type="file" className="sr-only" tabIndex={-1} accept={ACCEPT.join(',')} multiple onChange={(e) => {
            accept(e.target.files);
            // Lets the same file be picked again (e.g. after fixing it).
            e.target.value = '';
          }} />
      </div>
      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-danger">
          <XCircle className="size-4" aria-hidden />
          {error}
        </p>
      )}
      {files.length > 0 && (
        <ul className="flex flex-col gap-2">
          {files.map((f) => {
            const Icon = f.kind === 'docx' ? FileText : FileSpreadsheet;
            return (
              <li key={f.id} className="flex items-center gap-3 rounded-md border border-border bg-surface p-3">
                <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="ltr-run truncate text-start font-medium text-foreground">{f.name}</p>
                  <p className="text-sm text-muted-foreground">{t('upload.sizeKb', { size: formatNumber(Math.max(1, Math.round(f.sizeBytes / 1024)), lang) })}</p>
                </div>
                <FileStatus status={f.status} />
                {onRemove && (
                  <Button variant="ghost" size="icon-sm" aria-label={t('a11y.removeFile', { name: f.name })} onClick={() => onRemove(f.id)}>
                    <X className="size-4" aria-hidden />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FileStatus({ status }: { status: UploadedFile['status'] }) {
  const { t } = useTranslation();
  if (status === 'ready')
    return (
      <span className="flex items-center gap-1 text-sm text-success">
        <CheckCircle2 className="size-4" aria-hidden />
        {t('upload.ready')}
      </span>
    );
  if (status === 'failed')
    return (
      <span className="flex items-center gap-1 text-sm text-danger">
        <XCircle className="size-4" aria-hidden />
        {t('upload.failed')}
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-sm text-accent-text">
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      {t(status === 'uploading' ? 'upload.uploading' : 'upload.analyzing')}
    </span>
  );
}
