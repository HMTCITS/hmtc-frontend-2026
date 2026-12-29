'use client';

import { useId, useState } from 'react';
import { toast } from 'sonner';

import { PageStatusBadge } from '@/app/dashboard/cms/_components/page-status-badge';
import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import type { PageDetail } from '@/lib/cms/dto';

import {
  ReviewActionDialog,
  type ReviewActionDialogError,
} from './review-action-dialog';
import {
  REVIEW_ACTION_CONFIG,
  reviewErrorFeedback,
  reviewNotice,
  type ReviewPanelAction,
  visibleReviewActions,
} from './review-actions';
import { ReviewTimeline } from './review-timeline';
import { useRefreshPages, useReviewActions } from './use-review-actions';

export type ReviewPanelProps = {
  /** From `GET /api/cms/pages/:id`; `allowedActions` decides every button. */
  page: PageDetail;
  /**
   * `session.user.id` from `requireEditorSession()`. Used only to show "Kamu"
   * and to explain self-approval, never to decide what is allowed.
   */
  currentUserId: string;
  /**
   * Why the actions are unavailable right now, e.g. unsaved edits: they apply
   * to the saved page, not to what is on screen. Disables the buttons.
   */
  blockedReason?: string;
  /** Called with the page the API returns after a successful action. */
  onPageChange?: (page: PageDetail) => void;
};

/**
 * Review panel for one CMS page: current status, the review actions the server
 * allows this user (submit, request changes, publish), why publishing is not
 * offered when that is self-approval, and the review history.
 */
export function ReviewPanel({
  page,
  currentUserId,
  blockedReason,
  onPageChange,
}: ReviewPanelProps) {
  const headingId = useId();
  const blockedId = useId();
  const { mutate, isPending } = useReviewActions(page.id);
  const refreshPages = useRefreshPages();

  // The last action stays set while the dialog closes, so its copy does not
  // vanish mid-animation.
  const [dialogAction, setDialogAction] = useState<ReviewPanelAction | null>(
    null,
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] =
    useState<ReviewActionDialogError | null>(null);
  // Notes survive a failed request (e.g. a stale write) and clear on success.
  const [notes, setNotes] = useState<
    Partial<Record<ReviewPanelAction, string>>
  >({});

  const actions = visibleReviewActions(page.allowedActions);
  const notice = reviewNotice(page, currentUserId);
  // A re-fetched page may no longer allow the open action.
  const isDialogShown =
    dialogOpen && dialogAction !== null && actions.includes(dialogAction);

  function openDialog(action: ReviewPanelAction) {
    setDialogError(null);
    setDialogAction(action);
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setDialogError(null);
  }

  function handleOpenChange(open: boolean) {
    // The request is already on its way; keep the dialog until it settles.
    if (!open && !isPending) closeDialog();
  }

  function confirm(action: ReviewPanelAction, note: string) {
    setDialogError(null);
    mutate(
      { action, expectedUpdatedAt: page.updatedAt, note },
      {
        onSuccess: ({ page: next }) => {
          toast.success(REVIEW_ACTION_CONFIG[action].successMessage);
          setNotes((current) => ({ ...current, [action]: '' }));
          closeDialog();
          onPageChange?.(next);
        },
        onError: (error) => {
          const feedback = reviewErrorFeedback(error);

          if (feedback.kind === 'dialog') {
            setDialogError({
              message: feedback.message,
              details: feedback.details,
            });
            return;
          }

          closeDialog();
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
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <Typography
          as='h2'
          id={headingId}
          font='satoshi'
          weight='medium'
          variant='h4'
          className='text-foreground'
        >
          Review
        </Typography>
        <p>
          <span className='sr-only'>Status: </span>
          <PageStatusBadge status={page.status} />
        </p>
      </div>

      {notice ? (
        <div className='space-y-0.5 border-l-2 border-border pl-3'>
          <Typography
            as='p'
            font='satoshi'
            weight='medium'
            variant='s3'
            className='text-foreground'
          >
            {notice.title}
          </Typography>
          <Typography
            as='p'
            font='satoshi'
            variant='b4'
            className='text-foreground'
          >
            {notice.description}
          </Typography>
        </div>
      ) : null}

      {actions.length > 0 ? (
        <div className='space-y-2'>
          <div className='flex flex-wrap gap-2'>
            {actions.map((action) => (
              <Button
                key={action}
                type='button'
                size='sm'
                variant={REVIEW_ACTION_CONFIG[action].variant}
                disabled={isPending || blockedReason !== undefined}
                aria-describedby={blockedReason ? blockedId : undefined}
                onClick={() => openDialog(action)}
              >
                {REVIEW_ACTION_CONFIG[action].label}
              </Button>
            ))}
          </div>
          {blockedReason ? (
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
        </div>
      ) : notice ? null : (
        <Typography
          as='p'
          font='satoshi'
          variant='b4'
          className='text-muted-foreground'
        >
          Tidak ada aksi review yang tersedia untukmu pada status ini.
        </Typography>
      )}

      <div className='space-y-3'>
        <Typography
          as='h3'
          font='satoshi'
          weight='medium'
          variant='s2'
          className='text-foreground'
        >
          Riwayat
        </Typography>
        <ReviewTimeline history={page.history} currentUserId={currentUserId} />
      </div>

      {dialogAction ? (
        <ReviewActionDialog
          {...REVIEW_ACTION_CONFIG[dialogAction].dialog}
          open={isDialogShown}
          onOpenChange={handleOpenChange}
          value={notes[dialogAction] ?? ''}
          onValueChange={(value) =>
            setNotes((current) => ({ ...current, [dialogAction]: value }))
          }
          pending={isPending}
          error={dialogError}
          onConfirm={(value) => confirm(dialogAction, value)}
        />
      ) : null}
    </section>
  );
}
