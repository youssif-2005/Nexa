import { useState } from 'react';
import { Copy, UserPlus } from 'lucide-react';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { adminApi, useAdminMe, useAdmins, type AdminAccount } from '@/api/admin';
import { ApiError } from '@/api/http';
import { PageHeader } from '@/components/layout/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { toast } from '@/stores/toast';
import { useAdminMutation, useErrorMessage, useFormat } from './parts';

interface Link {
  name: string;
  url: string;
}

/** The one-time link, shown once. */
function LinkDialog({ link, onClose }: { link: Link | null; onClose: () => void }) {
  const { t } = useTranslation();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!.url);
      toast({ tone: 'success', title: t('admin.admins.copied') });
    } catch {
      toast({ tone: 'warning', title: t('admin.admins.copyFailed') });
    }
  };
  return (
    <Dialog
      open={link !== null}
      onOpenChange={(o) => !o && onClose()}
      title={link ? t('admin.admins.linkTitle', { name: link.name }) : ''}
      description={t('admin.admins.linkBody')}
      footer={
        <Button onClick={() => void copy()}>
          <Copy className="size-4" aria-hidden />
          {t('admin.admins.copy')}
        </Button>
      }
    >
      <Field label={t('admin.admins.linkLabel')}>
        {(a) => <Input {...a} readOnly dir="ltr" className="text-start font-mono text-sm" value={link?.url ?? ''} onFocus={(e) => e.target.select()} />}
      </Field>
    </Dialog>
  );
}

function AddDialog({ onLink }: { onLink: (link: Link) => void }) {
  const { t } = useTranslation();
  const message = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const add = useAdminMutation(
    async () => {
      try {
        return await adminApi.addAdmin(name.trim(), email.trim());
      } catch (e) {
        // Shown beside the field, not as a toast.
        const text = e instanceof ApiError && e.code === 'admin_exists' ? t('admin.admins.exists') : e instanceof ApiError && e.code === 'validation' ? t('admin.admins.emailError') : message(e);
        setErrors({ email: text });
        return null;
      }
    },
    (r) => {
      if (!r) return;
      onLink({ name: name.trim(), url: r.link });
      setOpen(false);
      setName('');
      setEmail('');
    },
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setErrors({});
        setOpen(o);
      }}
      trigger={
        <Button>
          <UserPlus className="size-5" aria-hidden />
          {t('admin.admins.add')}
        </Button>
      }
      title={t('admin.admins.addTitle')}
      description={t('admin.admins.addBody')}
    >
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          const found = {
            name: name.trim().length < 2 ? t('admin.admins.nameError') : undefined,
            email: z.email().safeParse(email.trim()).success ? undefined : t('admin.admins.emailError'),
          };
          setErrors(found);
          if (!found.name && !found.email) add.mutate(undefined);
        }}
      >
        <Field label={t('admin.admins.name')} error={errors.name} required>
          {(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />}
        </Field>
        <Field label={t('admin.admins.email')} error={errors.email} required>
          {(a) => <Input {...a} type="email" dir="ltr" className="text-start" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />}
        </Field>
        <Button type="submit" className="self-end" loading={add.isPending}>
          {t('admin.admins.create')}
        </Button>
      </form>
    </Dialog>
  );
}

const TONE = { active: 'success', invited: 'warning', disabled: 'danger' } as const;

export function AdminsPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const { data: me } = useAdminMe();
  const { data, isPending, isError, refetch } = useAdmins();
  const [link, setLink] = useState<Link | null>(null);
  const renew = useAdminMutation(
    (a: AdminAccount) => adminApi.newLink(a.id),
    (r, a) => setLink({ name: a.name, url: r.link }),
  );
  const toggle = useAdminMutation(
    ({ a, on }: { a: AdminAccount; on: boolean }) => adminApi.setAdminEnabled(a.id, on),
    (_r, { a, on }) => toast({ tone: 'success', title: t(`admin.admins.${on ? 'enabled' : 'disabled'}`, { name: a.name }) }),
  );

  return (
    <>
      <PageHeader title={t('admin.admins.title')} description={t('admin.admins.description')} action={<AddDialog onLink={setLink} />} />
      {isPending ? (
        <LoadingRegion>
          <SkeletonList />
        </LoadingRegion>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <Card className="py-2">
          <ul className="flex flex-col divide-y divide-border">
            {data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                <Avatar name={a.name} size="sm" />
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                    <bdi>{a.name}</bdi>
                    <Badge tone={TONE[a.status]}>{t(`admin.admins.status.${a.status}`)}</Badge>
                    {a.id === me?.id && <Badge tone="primary">{t('admin.admins.you')}</Badge>}
                  </p>
                  <p className="break-words text-sm text-muted-foreground">
                    <bdi>{a.email}</bdi> · {a.lastLoginAt ? t('admin.admins.lastLogin', { date: f.dateTime(a.lastLoginAt) }) : t('admin.admins.neverLogin')}
                  </p>
                </div>
                {a.id !== me?.id && (
                  <div className="flex flex-wrap gap-2">
                    {a.status === 'disabled' ? (
                      <Button variant="secondary" size="sm" onClick={() => toggle.mutate({ a, on: true })}>
                        {t('admin.admins.enable')}
                      </Button>
                    ) : (
                      <>
                        <Button variant="secondary" size="sm" onClick={() => renew.mutate(a)}>
                          {t('admin.admins.newLink')}
                        </Button>
                        <ConfirmDialog
                          trigger={
                            <Button variant="ghost" size="sm">
                              {t('admin.admins.disable')}
                            </Button>
                          }
                          title={t('admin.admins.disableTitle', { name: a.name })}
                          description={t('admin.admins.disableBody')}
                          confirmLabel={t('admin.admins.disable')}
                          onConfirm={() => toggle.mutate({ a, on: false })}
                        />
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <LinkDialog link={link} onClose={() => setLink(null)} />
    </>
  );
}
