import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale/id';
import { ArrowRight } from 'lucide-react';

import { PageStatusBadge } from '@/app/dashboard/cms/_components/page-status-badge';
import Typography from '@/components/Typography';
import type { ReviewEventDto } from '@/lib/cms/dto';
import type { PageStatus, ReviewAction } from '@/lib/cms/vocab';

const ACTION_LABEL: Record<ReviewAction, string> = {
  submitted: 'Diajukan untuk review',
  approved: 'Disetujui dan dipublikasikan',
  changes_requested: 'Perubahan diminta',
  unpublished: 'Diturunkan dari situs publik',
  archived: 'Diarsipkan',
};

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Event time in WIB, e.g. `6 Des 2026, 14.30 WIB`.
 *
 * A fixed zone, not the viewer's: the server and the browser then render the
 * same text, so a server-rendered timeline cannot cause a hydration mismatch.
 * The WIB wall-clock time is rebuilt as a local `Date` because `date-fns`
 * formats in the local zone.
 */
export function formatReviewTime(iso: string): string {
  const wib = new Date(Date.parse(iso) + WIB_OFFSET_MS);
  const wallClock = new Date(
    wib.getUTCFullYear(),
    wib.getUTCMonth(),
    wib.getUTCDate(),
    wib.getUTCHours(),
    wib.getUTCMinutes(),
  );
  return `${format(wallClock, 'd MMM yyyy, HH.mm', { locale: idLocale })} WIB`;
}

function StatusChange({
  from,
  to,
}: {
  from: PageStatus | null;
  to: PageStatus;
}) {
  return (
    <span className='inline-flex items-center gap-1'>
      {from ? (
        <>
          <PageStatusBadge status={from} />
          <ArrowRight
            className='size-3 text-muted-foreground'
            aria-hidden='true'
          />
          <span className='sr-only'>menjadi</span>
        </>
      ) : (
        <span className='sr-only'>Status menjadi</span>
      )}
      <PageStatusBadge status={to} />
    </span>
  );
}

/**
 * Review history, newest first as the API sends it.
 *
 * Only the current user's name is sent; everyone else arrives as "Anggota CMS",
 * so the current user is matched by id and shown as "Kamu".
 */
export function ReviewTimeline({
  history,
  currentUserId,
}: {
  history: readonly ReviewEventDto[];
  currentUserId: string;
}) {
  if (history.length === 0) {
    return (
      <Typography
        as='p'
        font='satoshi'
        variant='b4'
        className='text-muted-foreground'
      >
        Belum ada riwayat review.
      </Typography>
    );
  }

  return (
    <ol aria-label='Riwayat review' className='space-y-4'>
      {history.map((event) => (
        <li
          key={event.id}
          className='space-y-1.5 border-l-2 border-border pl-4'
        >
          <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
            <Typography
              as='p'
              font='satoshi'
              weight='medium'
              variant='s3'
              className='text-foreground'
            >
              {ACTION_LABEL[event.action]}
            </Typography>
            <StatusChange from={event.fromStatus} to={event.toStatus} />
          </div>
          <Typography
            as='p'
            font='satoshi'
            variant='c2'
            className='text-muted-foreground'
          >
            {event.actorId === currentUserId ? 'Kamu' : event.actorName}
            {' · '}
            <time dateTime={event.createdAt}>
              {formatReviewTime(event.createdAt)}
            </time>
          </Typography>
          {event.comment ? (
            <Typography
              as='p'
              font='satoshi'
              variant='b4'
              className='break-words whitespace-pre-line text-foreground'
            >
              {event.comment}
            </Typography>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
