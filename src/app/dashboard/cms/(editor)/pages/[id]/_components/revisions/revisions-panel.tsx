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
import type { PageDetail, RevisionSummary } from '@/lib/cms/dto';
import { CmsClientError } from '@/lib/cms-client';
import { cmsKeys } from '@/lib/query-keys';

import { formatReviewTime } from '../review/review-timeline';
import { RestoreRevisionDialog } from './restore-revision-dialog';
import { restoreErrorFeedback, revisionAuthorLabel } from './revision-actions';
import { useRestoreRevision, useRevisions } from './use-revisions';

export type RevisionsPanelProps = {
  /** From `GET /api/cms/pages/:id`; `allowedActions` decides the restore button. */
  page: PageDetail;
  /** `session.user.id`. Used only to show "Kamu", never to decide access. */
  currentUserId: string;
  /** Called with the page the API returns after a successful restore. */
  onPageChange?: (page: PageDetail) => void;
};

/**
 * Revision history of one CMS page, newest first, with restore (C8).
 *
 * Restore renders only when the server lists `restore` in `allowedActions`,
 * and always asks for confirmation first.
 */
export function RevisionsPanel({
  page,
  currentUserId,
  onPageChange,
}: RevisionsPanelProps) {
  const headingId = useId();
  const queryClient = useQueryClient();
  const revisions = useRevisions(page.id);
  const { mutate, isPending } = useRestoreRevision(page.id);

  // The chosen revision stays set while the dialog closes, so its copy does
  // not vanish mid-animation.
  const [target, setTarget] = useState<RevisionSummary | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const canRestore = page.allowedActions.includes('restore');
  const refreshPages = () =>
    queryClient.invalidateQueries({ queryKey: cmsKeys.pages() });

  function handleOpenChange(open: boolean) {
    // The request is already on its way; keep the dialog until it settles.
    if (!open && !isPending) setDialogOpen(false);
  }

  function confirm(revision: RevisionSummary) {
    mutate(
      { revisionId: revision.id, expectedUpdatedAt: page.updatedAt },
      {
        onSuccess: ({ page: next }) => {
          toast.success(`Revisi #${revision.revisionNumber} dipulihkan`, {
            description: 'Status halaman sekarang Draft.',
          });
          setDialogOpen(false);
          onPageChange?.(next);
        },
        onError: (error) => {
          const feedback = restoreErrorFeedback(error);
          setDialogOpen(false);
          toast.error(feedback.title, {
            description: feedback.description,
            ...(feedback.refresh === 'action'
              ? {
                  duration: 10_000,
                  action: {
                    label: 'Muat ulang',
                    onClick: () => void refreshPages(),
                  },
                }
              : {}),
          });
          if (feedback.refresh === 'auto') void refreshPages();
        },
      },
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className='space-y-5 rounded-lg border border-border bg-card p-5'
    >
      <div className='space-y-1'>
        <Typography
          as='h2'
          id={headingId}
          font='satoshi'
          weight='medium'
          variant='h4'
          className='text-foreground'
        >
          Revisi
        </Typography>
        <Typography
          as='p'
          font='satoshi'
          variant='b4'
          className='text-muted-foreground'
        >
          Snapshot dibuat setiap kali halaman dipublikasikan atau dipratinjau.
          Memulihkan revisi tidak mengubah halaman publik.
        </Typography>
      </div>

      {revisions.isPending ? (
        <CmsLoading rows={2} />
      ) : revisions.isError ? (
        revisions.error instanceof CmsClientError &&
        (revisions.error.code === 'forbidden' ||
          revisions.error.code === 'unauthenticated') ? (
          <CmsPermissionDenied code={revisions.error.code} />
        ) : (
          <CmsError
            message='Daftar revisi gagal dimuat.'
            onRetry={() => void revisions.refetch()}
          />
        )
      ) : revisions.data.items.length === 0 ? (
        <CmsEmpty
          title='Belum ada revisi'
          description='Revisi pertama dibuat saat halaman dipublikasikan atau dipratinjau.'
        />
      ) : (
        <ol aria-label='Daftar revisi' className='space-y-3'>
          {revisions.data.items.map((revision) => (
            <li
              key={revision.id}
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
                    Revisi #{revision.revisionNumber}
                  </Typography>
                  {revision.isPublished ? (
                    <span className='inline-flex items-center rounded-full bg-primary px-2 py-0.5 text-primary-foreground'>
                      <Typography
                        as='span'
                        font='satoshi'
                        weight='medium'
                        variant='c2'
                      >
                        Live
                      </Typography>
                    </span>
                  ) : null}
                </div>
                <Typography
                  as='p'
                  font='satoshi'
                  variant='b4'
                  className='break-words text-foreground'
                >
                  {revision.title}
                </Typography>
                <Typography
                  as='p'
                  font='satoshi'
                  variant='c2'
                  className='text-muted-foreground'
                >
                  {revisionAuthorLabel(revision, currentUserId)}
                  {' · '}
                  <time dateTime={revision.createdAt}>
                    {formatReviewTime(revision.createdAt)}
                  </time>
                </Typography>
                {revision.changeNote ? (
                  <Typography
                    as='p'
                    font='satoshi'
                    variant='b4'
                    className='break-words whitespace-pre-line text-foreground'
                  >
                    {revision.changeNote}
                  </Typography>
                ) : null}
              </div>
              {canRestore ? (
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  disabled={isPending}
                  aria-label={`Pulihkan revisi #${revision.revisionNumber}`}
                  onClick={() => {
                    setTarget(revision);
                    setDialogOpen(true);
                  }}
                >
                  Pulihkan
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      <RestoreRevisionDialog
        revision={target}
        open={dialogOpen && canRestore}
        onOpenChange={handleOpenChange}
        pending={isPending}
        onConfirm={confirm}
      />
    </section>
  );
}
