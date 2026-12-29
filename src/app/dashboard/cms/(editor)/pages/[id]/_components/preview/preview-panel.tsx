'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { toast } from 'sonner';

import {
  CmsEmpty,
  CmsError,
  CmsLoading,
  CmsPermissionDenied,
} from '@/app/dashboard/cms/_components/cms-states';
import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import type { PageDetail, PreviewGrantDto } from '@/lib/cms/dto';
import { CmsClientError } from '@/lib/cms-client';
import { cmsKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

import { formatReviewTime } from '../review/review-timeline';
import { BearerLinkWarning } from './bearer-link-warning';
import {
  absolutePreviewUrl,
  canOfferRevoke,
  GRANT_STATE_LABEL,
  type GrantState,
  grantState,
  previewErrorFeedback,
} from './preview-grants';
import {
  type CreatedPreviewLink,
  PreviewLinkDialog,
} from './preview-link-dialog';
import { RevokeGrantDialog } from './revoke-grant-dialog';
import {
  useCreatePreviewGrant,
  usePreviewGrants,
  useRevokePreviewGrant,
} from './use-preview-grants';

export type PreviewPanelProps = {
  /** From `GET /api/cms/pages/:id`; `allowedActions` decides "Buat link". */
  page: PageDetail;
  /** `session.user.id`. Shows "Kamu" and offers revoke on the user's own links. */
  currentUserId: string;
  /**
   * Offer revoke on everyone's links: pass `true` for an admin or a publisher
   * of the page's department. The server enforces the same rule regardless.
   */
  canRevokeOthers?: boolean;
  /**
   * Why a link cannot be made right now, e.g. unsaved edits: a link shows the
   * saved page, not what is on screen. Disables "Buat link preview".
   */
  blockedReason?: string;
};

const STATE_STYLES: Record<GrantState, string> = {
  active: 'bg-primary text-primary-foreground',
  expired: 'bg-muted text-muted-foreground',
  revoked: 'bg-secondary text-secondary-foreground',
};

function toastFeedback(error: unknown, fallback: string, refresh: () => void) {
  const feedback = previewErrorFeedback(error, fallback);
  toast.error(feedback.title, { description: feedback.description });
  if (feedback.refresh) refresh();
}

/**
 * Preview links for one CMS page (C5): mint a bearer link and copy its URL
 * once, list every grant with its state, and revoke active ones.
 */
export function PreviewPanel({
  page,
  currentUserId,
  canRevokeOthers = false,
  blockedReason,
}: PreviewPanelProps) {
  const headingId = useId();
  const blockedId = useId();
  const queryClient = useQueryClient();
  const grants = usePreviewGrants(page.id);
  const create = useCreatePreviewGrant(page.id);
  const revoke = useRevokePreviewGrant(page.id);

  const [created, setCreated] = useState<CreatedPreviewLink | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);

  const canCreate = page.allowedActions.includes('create_preview');
  const refresh = () =>
    void queryClient.invalidateQueries({
      queryKey: cmsKeys.pageDetail(page.id),
    });

  function createLink() {
    create.mutate(undefined, {
      onSuccess: ({ grant, url }) => {
        setCreated({
          url: absolutePreviewUrl(url, window.location.origin),
          expiresAt: grant.expiresAt,
        });
      },
      onError: (error) =>
        toastFeedback(error, 'Gagal membuat link preview.', refresh),
    });
  }

  function confirmRevoke() {
    if (revokeTarget === null) return;
    revoke.mutate(revokeTarget, {
      onSuccess: () => {
        toast.success('Link preview dicabut');
        setRevokeTarget(null);
      },
      onError: (error) => {
        setRevokeTarget(null);
        toastFeedback(error, 'Gagal mencabut link preview.', refresh);
      },
    });
  }

  // Grant states depend on the clock; this panel renders only on the client
  // after the list arrives, so there is no server/client mismatch.
  const now = Date.now();

  return (
    <section
      aria-labelledby={headingId}
      className='space-y-5 rounded-lg border border-border bg-card p-5'
    >
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='space-y-1'>
          <Typography
            as='h2'
            id={headingId}
            font='satoshi'
            weight='medium'
            variant='h4'
            className='text-foreground'
          >
            Link preview
          </Typography>
          <Typography
            as='p'
            font='satoshi'
            variant='b4'
            className='text-muted-foreground'
          >
            Tunjukkan isi halaman yang sedang diedit sebelum dipublikasikan.
            Link tidak bisa dipakai untuk mengedit.
          </Typography>
        </div>
        {canCreate ? (
          <Button
            type='button'
            size='sm'
            disabled={create.isPending || blockedReason !== undefined}
            aria-describedby={blockedReason ? blockedId : undefined}
            onClick={createLink}
          >
            {create.isPending ? 'Membuat…' : 'Buat link preview'}
          </Button>
        ) : null}
      </div>

      {canCreate && blockedReason ? (
        <Typography
          as='p'
          id={blockedId}
          font='satoshi'
          variant='c1'
          className='text-muted-foreground'
        >
          {blockedReason}
        </Typography>
      ) : null}

      {canCreate ? <BearerLinkWarning /> : null}

      {grants.isPending ? (
        <CmsLoading rows={2} />
      ) : grants.isError ? (
        grants.error instanceof CmsClientError &&
        (grants.error.code === 'forbidden' ||
          grants.error.code === 'unauthenticated') ? (
          <CmsPermissionDenied code={grants.error.code} />
        ) : (
          <CmsError
            message='Daftar link preview gagal dimuat.'
            onRetry={() => void grants.refetch()}
          />
        )
      ) : grants.data.items.length === 0 ? (
        <CmsEmpty
          title='Belum ada link preview'
          description='Link yang dibuat akan muncul di sini beserta masa berlakunya.'
        />
      ) : (
        <ul aria-label='Daftar link preview' className='space-y-3'>
          {grants.data.items.map((grant: PreviewGrantDto) => {
            const state = grantState(grant, now);
            return (
              <li
                key={grant.id}
                className='flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3'
              >
                <div className='min-w-0 space-y-1'>
                  <div className='flex flex-wrap items-center gap-2'>
                    <Typography
                      as='p'
                      font='satoshi'
                      weight='medium'
                      variant='s3'
                      className='text-foreground'
                    >
                      Dibuat{' '}
                      <time dateTime={grant.createdAt}>
                        {formatReviewTime(grant.createdAt)}
                      </time>
                    </Typography>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full px-2 py-0.5',
                        STATE_STYLES[state],
                      )}
                    >
                      <Typography
                        as='span'
                        font='satoshi'
                        weight='medium'
                        variant='c2'
                      >
                        {GRANT_STATE_LABEL[state]}
                      </Typography>
                    </span>
                  </div>
                  <Typography
                    as='p'
                    font='satoshi'
                    variant='c2'
                    className='text-muted-foreground'
                  >
                    {grant.createdById === currentUserId
                      ? 'Kamu'
                      : 'Anggota CMS'}
                    {' · '}
                    {grant.revokedAt !== null ? (
                      <>
                        Dicabut{' '}
                        <time dateTime={grant.revokedAt}>
                          {formatReviewTime(grant.revokedAt)}
                        </time>
                      </>
                    ) : (
                      <>
                        {state === 'expired' ? 'Berakhir' : 'Berlaku sampai'}{' '}
                        <time dateTime={grant.expiresAt}>
                          {formatReviewTime(grant.expiresAt)}
                        </time>
                      </>
                    )}
                  </Typography>
                </div>
                {canOfferRevoke(
                  grant,
                  state,
                  currentUserId,
                  canRevokeOthers,
                ) ? (
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    disabled={revoke.isPending}
                    aria-label={`Cabut link preview yang dibuat ${formatReviewTime(grant.createdAt)}`}
                    onClick={() => setRevokeTarget(grant.id)}
                  >
                    Cabut
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <PreviewLinkDialog link={created} onClose={() => setCreated(null)} />
      <RevokeGrantDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !revoke.isPending) setRevokeTarget(null);
        }}
        pending={revoke.isPending}
        onConfirm={confirmRevoke}
      />
    </section>
  );
}
