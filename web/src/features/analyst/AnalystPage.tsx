import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, AlertOctagon, Download, FileSpreadsheet, FileText, FileUp, Loader2, PanelLeftClose, PanelLeftOpen, RefreshCw, Sheet, Trash2, CheckCircle2, XCircle } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys, useAnalysis, useAnalystFiles } from '@/api/hooks';
import type { AnalystAnswer, ChatMessage, FileAnalysis, UploadedFile } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChatPanel } from '@/components/ui/ChatPanel';
import { AiProgress } from '@/components/ui/AiProgress';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { FileUploader } from '@/components/ui/FileUploader';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '@/components/ui/DropdownMenu';
import { LoadingRegion, Skeleton, SkeletonCard } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { DataTable, HBarChart, TrendChart, ColumnChart } from '@/components/charts/Charts';
import { toast } from '@/stores/toast';
import { AnalysisView, monthName, useInsightParams, useLang, weekdayName } from './AnalysisView';

const FILES_KEY = ['analyst-files'];

/** Width of an element, for layouts that depend on the space the page really has (not the window). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// ---------- File library ----------

function FileRow({ file, selected, onSelect, onRetry, onRemove }: { file: UploadedFile; selected: boolean; onSelect: () => void; onRetry: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const Icon = file.kind === 'docx' ? FileText : FileSpreadsheet;
  const busy = file.status === 'uploading' || file.status === 'analyzing';
  return (
    <li className={cn('group relative rounded-md border p-3 transition-colors', selected ? 'border-primary bg-primary-soft' : 'border-border bg-surface hover:bg-surface-2')}>
      <div className="flex items-start gap-2.5">
        <Icon className={cn('mt-0.5 size-5 shrink-0', selected ? 'text-primary-text' : 'text-muted-foreground')} aria-hidden />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onSelect} aria-current={selected || undefined} aria-label={t('analyst.library.open', { name: file.name })} className="block w-full outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline focus-visible:after:outline-[length:var(--focus-ring-width)] focus-visible:after:outline-ring">
            <span className="ltr-run block truncate text-start font-medium text-foreground">{file.name}</span>
          </button>
          <span className="mt-0.5 flex items-center gap-1 text-sm">
            {file.status === 'ready' && (
              <>
                <CheckCircle2 className="size-3.5 text-success" aria-hidden />
                <span className="text-muted-foreground">{formatDate(file.uploadedAt, lang, { day: 'numeric', month: 'short' })}</span>
              </>
            )}
            {busy && (
              <span className="flex items-center gap-1 text-accent-text">
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                {t(file.status === 'uploading' ? 'upload.uploading' : 'upload.analyzing')}
              </span>
            )}
            {file.status === 'failed' && (
              <span className="flex items-center gap-1 text-danger">
                <XCircle className="size-3.5" aria-hidden />
                {t('upload.failed')}
              </span>
            )}
          </span>
        </div>
        {!busy && (
          <Button variant="ghost" size="icon-sm" className="relative z-10 -me-1 -mt-1 opacity-70 hover:opacity-100" aria-label={t('analyst.library.remove', { name: file.name })} onClick={onRemove}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        )}
      </div>
      {file.status === 'failed' && (
        <div className="relative z-10 mt-2 ps-7.5">
          <p className="text-sm text-muted-foreground">{t(`analyst.failReason.${file.failReason ?? 'corrupted'}`)}</p>
          <Button variant="secondary" size="sm" className="mt-2" onClick={onRetry}>
            <RefreshCw className="size-4" aria-hidden />
            {t('analyst.library.retry')}
          </Button>
        </div>
      )}
    </li>
  );
}

// ---------- Chat attachments ----------

function Attachment({ kind, analysis }: { kind: string; analysis: FileAnalysis }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (!analysis.byProduct) return null;
  if (kind === 'products')
    return <HBarChart height={170} data={analysis.byProduct.map((p) => ({ label: p.product, value: p.revenue }))} format="currency" seriesName={t('analyst.charts.revenue')} />;
  if (kind === 'months' && analysis.byMonth?.length)
    return <TrendChart height={170} data={analysis.byMonth!.map((p) => ({ label: monthName(p.month, lang), value: p.revenue }))} format="currency" seriesName={t('analyst.charts.revenue')} />;
  if (kind === 'weekdays' && analysis.byWeekday?.length)
    return <ColumnChart height={170} data={analysis.byWeekday!.map((d) => ({ label: weekdayName(d.day, lang, 'short'), value: d.orders }))} format="count" seriesName={t('analyst.charts.orders')} />;
  if (kind !== 'table') return null;
  const sorted = [...analysis.byProduct].sort((a, b) => a.revenue - b.revenue);
  return (
    <DataTable
      caption={t('analyst.charts.products.title')}
      columns={[t('analyst.charts.product'), t('analyst.charts.units'), t('analyst.charts.revenue')]}
      rows={sorted.map((p) => [p.product, formatNumber(p.units, lang), formatCurrency(p.revenue, lang)])}
    />
  );
}

// ---------- Page ----------

let idSeq = 0;
const newId = () => `m${Date.now()}_${++idSeq}`;

export function AnalystPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const files = useAnalystFiles();
  const list = files.data ?? [];
  const selectedId = params.get('file') ?? list.find((f) => f.status === 'ready')?.id;
  const selected = list.find((f) => f.id === selectedId);
  const analysis = useAnalysis(selected?.status === 'ready' ? selected.id : undefined);
  const [libraryOpen, setLibraryOpen] = useState(true);
  // On phones and tablets the library folds into one row, so the analysis is visible first.
  const isLg = useMediaQuery('(min-width: 1024px)');
  const [phoneLibrary, setPhoneLibrary] = useState(false);
  const [tab, setTab] = useState('analysis');
  const [chats, setChats] = useState<Record<string, ChatMessage[]>>({});
  const [typing, setTyping] = useState(false);
  const [ref, width] = useWidth<HTMLDivElement>();
  const answerParams = useInsightParams();
  const stages = useMemo(() => t('analyst.stages', { returnObjects: true }) as string[], [t]);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearInterval), []);

  // Three columns only when there is room for a readable analysis area; otherwise chat becomes a tab.
  const libraryWidth = libraryOpen ? 280 + 24 : 44 + 24;
  const wide = width - libraryWidth - (380 + 24) >= 500;
  const messages = (selected && chats[selected.id]) || [];

  const select = (id: string) => {
    setParams({ file: id }, { replace: true });
    setPhoneLibrary(false);
  };
  const patchFile = (id: string, patch: Partial<UploadedFile>) =>
    queryClient.setQueryData<UploadedFile[]>(FILES_KEY, (old) => (old ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const refreshDashboard = () => void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });

  const running = useRef(new Set<string>());
  const run = async (file: UploadedFile) => {
    running.current.add(file.id);
    try {
      await api.analyst.process(file.id, (status, failReason) => {
        patchFile(file.id, { status, failReason: status === 'failed' ? failReason ?? 'corrupted' : undefined });
        if (status === 'ready') {
          void queryClient.invalidateQueries({ queryKey: ['analysis', file.id] });
          toast({ tone: 'success', title: t('analyst.library.uploaded'), description: file.name });
          refreshDashboard();
        }
      });
    } catch {
      patchFile(file.id, { status: 'failed', failReason: 'timeout' });
    } finally {
      running.current.delete(file.id);
    }
  };
  // A file left "analyzing" (the page was closed mid-way) is analyzed again when the page opens.
  useEffect(() => {
    list.filter((f) => f.status === 'analyzing' && !running.current.has(f.id)).forEach((f) => void run(f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.data]);

  const onFiles = (picked: File[]) => {
    picked.forEach(async (f, i) => {
      let item: UploadedFile;
      try {
        item = await api.analyst.add(f);
      } catch {
        toast({ tone: 'error', title: t('upload.failed'), description: f.name });
        return;
      }
      queryClient.setQueryData<UploadedFile[]>(FILES_KEY, (old) => [item, ...(old ?? [])]);
      if (i === 0) select(item.id);
      if (item.status !== 'failed') void run(item);
    });
  };

  const remove = async (file: UploadedFile) => {
    queryClient.setQueryData<UploadedFile[]>(FILES_KEY, (old) => (old ?? []).filter((f) => f.id !== file.id));
    if (file.id === selectedId) setParams({}, { replace: true });
    await api.analyst.remove(file.id);
    toast({ tone: 'info', title: t('analyst.library.removed') });
    refreshDashboard();
  };

  const addSample = async () => {
    const item = await api.analyst.addSample();
    queryClient.setQueryData<UploadedFile[]>(FILES_KEY, (old) => [item, ...(old ?? [])]);
    select(item.id);
    void run(item);
  };

  /** Writes the answer word by word (mock streaming). */
  const stream = (fileId: string, answer: AnalystAnswer) => {
    // C3: the server's sentence when the model wrote one; otherwise the template from intent + params.
    const text = answer.text?.trim() || t(`analyst.answers.${answer.intent}`, answerParams(answer.intent, answer.params));
    const id = newId();
    const words = text.split(' ');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const base: ChatMessage = { id, role: 'assistant', text: '', createdAt: new Date().toISOString(), attachment: answer.attachment, streaming: true };
    setChats((c) => ({ ...c, [fileId]: [...(c[fileId] ?? []), base] }));
    let i = reduced ? words.length : 0;
    const tick = () => {
      i += 1;
      const done = i >= words.length;
      setChats((c) => ({ ...c, [fileId]: (c[fileId] ?? []).map((m) => (m.id === id ? { ...m, text: words.slice(0, i).join(' '), streaming: !done } : m)) }));
      return done;
    };
    if (tick()) return;
    const timer = window.setInterval(() => {
      if (tick()) clearInterval(timer);
    }, 45);
    timers.current.push(timer);
  };

  const ask = async (question: string) => {
    if (!selected) return;
    const fileId = selected.id;
    setChats((c) => ({ ...c, [fileId]: [...(c[fileId] ?? []), { id: newId(), role: 'user', text: question, createdAt: new Date().toISOString() }] }));
    setTyping(true);
    try {
      stream(fileId, await api.analyst.ask(fileId, question));
    } catch {
      toast({ tone: 'error', title: t('analyst.chat.failed') });
    } finally {
      setTyping(false);
    }
  };

  const regenerate = async (messageId: string) => {
    if (!selected) return;
    const fileId = selected.id;
    const log = chats[fileId] ?? [];
    const index = log.findIndex((m) => m.id === messageId);
    const question = [...log.slice(0, index)].reverse().find((m) => m.role === 'user')?.text;
    if (!question) return;
    setChats((c) => ({ ...c, [fileId]: log.filter((m) => m.id !== messageId) }));
    setTyping(true);
    try {
      stream(fileId, await api.analyst.ask(fileId, question));
    } finally {
      setTyping(false);
    }
  };

  const explain = (title: string) => {
    if (!wide) setTab('chat');
    void ask(t('analyst.charts.explainPrompt', { title }));
  };

  const exportReport = (format: string) => toast({ tone: 'info', title: t('analyst.export.preparing', { format }), description: t('analyst.export.demo') });

  const suggestions =
    analysis.data?.kind === 'document'
      ? [t('analyst.chat.suggestions.docSummary'), t('analyst.chat.suggestions.docRequests')]
      : analysis.data?.kind === 'table'
        ? (analysis.data.table?.columns ?? []).slice(0, 3).map((c) => t('analyst.chat.suggestions.column', { column: c.name }))
        : ['topProduct', 'bestDay', 'growth', 'lowProduct'].map((k) => t(`analyst.chat.suggestions.${k}`));

  // ---------- Areas ----------

  const library = (
    <aside aria-labelledby="library-title" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="library-title" className="text-lg font-semibold text-foreground">
          {isLg || list.length === 0 ? (
            t('analyst.library.title')
          ) : (
            <button type="button" aria-expanded={phoneLibrary} aria-controls="library-body" onClick={() => setPhoneLibrary((o) => !o)} className="flex items-center gap-2">
              {t('analyst.library.title')}
              <span className="rounded-full bg-surface-2 px-2 text-sm font-medium text-muted-foreground">{formatNumber(list.length, lang)}</span>
              <ChevronDown className={cn('size-5 transition-transform', phoneLibrary && 'rotate-180')} aria-hidden />
            </button>
          )}
        </h2>
        <Button variant="ghost" size="icon-sm" aria-label={t('analyst.library.collapse')} aria-expanded onClick={() => setLibraryOpen(false)} className="hidden lg:inline-flex">
          <PanelLeftClose className="rtl-flip size-4" aria-hidden />
        </Button>
      </div>
      <div id="library-body" className={cn('flex flex-col gap-4', !isLg && list.length > 0 && !phoneLibrary && 'hidden')}>
      <FileUploader files={[]} onFiles={onFiles} />
      {files.isLoading ? (
        <LoadingRegion className="flex flex-col gap-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </LoadingRegion>
      ) : (
        list.length > 0 && (
          <ul className="flex flex-col gap-2">
            {list.map((f) => (
              <FileRow key={f.id} file={f} selected={f.id === selectedId} onSelect={() => select(f.id)} onRetry={() => void run(f)} onRemove={() => void remove(f)} />
            ))}
          </ul>
        )
      )}
      </div>
    </aside>
  );

  const main = (() => {
    if (files.isError) return <Card><ErrorState onRetry={() => void files.refetch()} /></Card>;
    if (files.isLoading) return <LoadingRegion className="flex flex-col gap-4"><SkeletonCard /><Skeleton className="h-64 rounded-lg" /></LoadingRegion>;
    if (list.length === 0)
      return (
        <Card>
          <EmptyState
            icon={<FileUp className="size-6" />}
            title={t('analyst.empty.title')}
            description={t('analyst.empty.body')}
            action={
              <Button variant="secondary" onClick={() => void addSample()}>
                <Sheet className="size-4" aria-hidden />
                {t('analyst.empty.sample')}
              </Button>
            }
          />
        </Card>
      );
    if (!selected) return <Card><EmptyState icon={<FileSpreadsheet className="size-6" />} title={t('analyst.pick.title')} description={t('analyst.pick.body')} /></Card>;
    if (selected.status === 'uploading' || selected.status === 'analyzing')
      return (
        <Card>
          <AiProgress key={selected.id} title={t('analyst.notReady.analyzingTitle')} stages={stages} duration={4200} />
        </Card>
      );
    if (selected.status === 'failed')
      return (
        <Card>
          <EmptyState
            tone="danger"
            icon={<AlertOctagon className="size-6" />}
            title={t('analyst.notReady.failedTitle')}
            description={t('analyst.notReady.failedBody', { reason: t(`analyst.failReason.${selected.failReason ?? 'corrupted'}`) })}
            action={
              <Button variant="secondary" onClick={() => void run(selected)}>
                <RefreshCw className="size-4" aria-hidden />
                {t('analyst.library.retry')}
              </Button>
            }
          />
        </Card>
      );
    if (analysis.isError) return <Card><ErrorState onRetry={() => void analysis.refetch()} /></Card>;
    if (!analysis.data)
      return (
        <LoadingRegion className="flex flex-col gap-4">
          <SkeletonCard />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => <SkeletonCard key={i} />)}
          </div>
          <Skeleton className="h-72 rounded-lg" />
        </LoadingRegion>
      );
    return <AnalysisView file={selected} analysis={analysis.data} onExplain={explain} />;
  })();

  const chatReady = selected?.status === 'ready' && analysis.data;
  const chat = (
    <section aria-labelledby={wide ? 'chat-title' : undefined} aria-label={wide ? undefined : t('analyst.chat.title')} className="flex h-[min(640px,calc(100dvh-12rem))] flex-col rounded-lg border border-border bg-surface p-4 shadow-sm">
      {wide && (
        <h2 id="chat-title" className="text-lg font-semibold text-foreground">
          {t('analyst.chat.title')}
        </h2>
      )}
      {chatReady ? (
        <>
          <p className="mb-3 mt-1 text-sm text-accent-text">
            <Trans i18nKey="analyst.chat.context" values={{ file: selected.name }} components={{ file: <span className="ltr-run" /> }} />
          </p>
          <ChatPanel
            key={selected.id}
            className="min-h-0 flex-1"
            hideContext
            messages={messages}
            onSend={(q) => void ask(q)}
            typing={typing}
            suggestions={suggestions}
            placeholder={t('analyst.chat.placeholder')}
            onRegenerate={(id) => void regenerate(id)}
            renderAttachment={(m) => <Attachment kind={m.attachment!} analysis={analysis.data!} />}
          />
        </>
      ) : (
        <p className="m-auto max-w-56 text-center text-muted-foreground">{t('analyst.chat.noFile')}</p>
      )}
    </section>
  );

  return (
    <>
      <PageHeader
        title={t('analyst.title')}
        description={t('analyst.description')}
        action={
          <DropdownMenu>
            <DropdownTrigger asChild>
              <Button variant="secondary" disabled={!analysis.data}>
                <Download className="size-4" aria-hidden />
                {t('analyst.export.label')}
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownItem onSelect={() => exportReport('PDF')}>
                <FileText className="size-4" aria-hidden />
                {t('analyst.export.pdf')}
              </DropdownItem>
              <DropdownItem onSelect={() => exportReport('Excel')}>
                <FileSpreadsheet className="size-4" aria-hidden />
                {t('analyst.export.excel')}
              </DropdownItem>
            </DropdownContent>
          </DropdownMenu>
        }
      />
      <div ref={ref} className={cn('grid items-start gap-6', libraryOpen ? 'lg:grid-cols-[280px_minmax(0,1fr)]' : 'lg:grid-cols-[auto_minmax(0,1fr)]', wide && (libraryOpen ? 'lg:grid-cols-[280px_minmax(0,1fr)_380px]' : 'lg:grid-cols-[auto_minmax(0,1fr)_380px]'))}>
        {libraryOpen ? (
          library
        ) : (
          <div className="hidden lg:block">
            <Button variant="secondary" size="icon" aria-label={t('analyst.library.expand')} aria-expanded={false} onClick={() => setLibraryOpen(true)}>
              <PanelLeftOpen className="rtl-flip size-5" aria-hidden />
            </Button>
          </div>
        )}
        {wide ? (
          <>
            <div className="min-w-0">{main}</div>
            <div className="sticky top-[calc(var(--topbar-height)+1.5rem)]">{chat}</div>
          </>
        ) : (
          <Tabs value={tab} onValueChange={setTab} className="min-w-0">
            <TabsList>
              <TabsTrigger value="analysis">{t('analyst.chat.analysisTab')}</TabsTrigger>
              <TabsTrigger value="chat">{t('analyst.chat.title')}</TabsTrigger>
            </TabsList>
            <TabsContent value="analysis">{main}</TabsContent>
            <TabsContent value="chat" forceMount className="data-[state=inactive]:hidden">
              {chat}
            </TabsContent>
          </Tabs>
        )}
      </div>
    </>
  );
}
