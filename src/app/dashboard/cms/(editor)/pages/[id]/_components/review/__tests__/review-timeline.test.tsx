import '@testing-library/jest-dom';

import { render, screen, within } from '@testing-library/react';

import type { ReviewEventDto } from '@/lib/cms/dto';

import { formatReviewTime, ReviewTimeline } from '../review-timeline';

/** lucide-react ships ESM only; Jest does not transform node_modules here. */
jest.mock('lucide-react', () => ({
  ArrowRight: () => null,
  RefreshCw: () => null,
  ShieldAlert: () => null,
}));

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function event(
  overrides: Partial<ReviewEventDto> & Pick<ReviewEventDto, 'id' | 'action'>,
): ReviewEventDto {
  return {
    fromStatus: 'in_review',
    toStatus: 'published',
    comment: null,
    actorId: OTHER,
    actorName: 'Anggota CMS',
    createdAt: '2026-12-01T03:00:00.000Z',
    ...overrides,
  };
}

/** Newest first, as `GET /api/cms/pages/:id` sends it. */
const HISTORY: ReviewEventDto[] = [
  event({
    id: 5,
    action: 'archived',
    fromStatus: 'draft',
    toStatus: 'archived',
    createdAt: '2026-12-06T07:30:00.000Z',
  }),
  event({
    id: 4,
    action: 'unpublished',
    fromStatus: 'published',
    toStatus: 'draft',
    createdAt: '2026-12-05T07:30:00.000Z',
  }),
  event({
    id: 3,
    action: 'approved',
    fromStatus: 'in_review',
    toStatus: 'published',
    comment: 'Menambahkan jadwal hari kedua.',
    createdAt: '2026-12-04T07:30:00.000Z',
  }),
  event({
    id: 2,
    action: 'changes_requested',
    fromStatus: 'in_review',
    toStatus: 'changes_requested',
    comment: 'Tanggal pendaftaran belum sesuai poster.',
    createdAt: '2026-12-03T07:30:00.000Z',
  }),
  event({
    id: 1,
    action: 'submitted',
    fromStatus: null,
    toStatus: 'in_review',
    actorId: ME,
    actorName: 'Rina Editor',
    createdAt: '2026-12-02T07:30:00.000Z',
  }),
];

function renderTimeline(history = HISTORY) {
  render(<ReviewTimeline history={history} currentUserId={ME} />);
}

const items = () =>
  within(screen.getByRole('list', { name: 'Riwayat review' })).getAllByRole(
    'listitem',
  );

describe('ReviewTimeline', () => {
  it('lists events in the order given, with a label for every action', () => {
    renderTimeline();

    const labels = [
      'Diarsipkan',
      'Diturunkan dari situs publik',
      'Disetujui dan dipublikasikan',
      'Perubahan diminta',
      'Diajukan untuk review',
    ];
    expect(items()).toHaveLength(labels.length);
    items().forEach((item, index) => {
      expect(within(item).getByText(labels[index])).toBeInTheDocument();
    });
  });

  it('shows "Kamu" for the current user and the API name for everyone else', () => {
    renderTimeline();

    const mine = items()[4];
    expect(within(mine).getByText(/^Kamu/)).toBeInTheDocument();
    expect(within(mine).queryByText(/Rina Editor/)).toBeNull();
    expect(within(items()[3]).getByText(/^Anggota CMS/)).toBeInTheDocument();
  });

  it('shows from and to statuses, or only the new status when there was none', () => {
    renderTimeline();

    const changesRequested = items()[3];
    expect(within(changesRequested).getByText('In review')).toBeInTheDocument();
    expect(within(changesRequested).getByText('menjadi')).toBeInTheDocument();
    expect(
      within(changesRequested).getByText('Perlu revisi'),
    ).toBeInTheDocument();

    const submitted = items()[4];
    expect(within(submitted).getByText('Status menjadi')).toBeInTheDocument();
    expect(within(submitted).queryByText('menjadi')).toBeNull();
    expect(within(submitted).getByText('In review')).toBeInTheDocument();
  });

  it('shows the comment when there is one', () => {
    renderTimeline();

    expect(
      within(items()[3]).getByText('Tanggal pendaftaran belum sesuai poster.'),
    ).toBeInTheDocument();
    expect(
      within(items()[2]).getByText('Menambahkan jadwal hari kedua.'),
    ).toBeInTheDocument();
  });

  it('puts the time in a <time> element with the ISO timestamp', () => {
    renderTimeline();

    const time = items()[0].querySelector('time');
    expect(time).toHaveAttribute('datetime', '2026-12-06T07:30:00.000Z');
    expect(time).toHaveTextContent('6 Des 2026, 14.30 WIB');
  });

  it('shows the empty state when there is no history', () => {
    renderTimeline([]);

    expect(screen.getByText('Belum ada riwayat review.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('formatReviewTime', () => {
  it('formats in WIB with Indonesian month names, whatever the local zone', () => {
    expect(formatReviewTime('2026-12-06T07:30:00.000Z')).toBe(
      '6 Des 2026, 14.30 WIB',
    );
    // 18:00 UTC on 31 Dec is already the next day and year in WIB.
    expect(formatReviewTime('2026-12-31T18:05:00+00:00')).toBe(
      '1 Jan 2027, 01.05 WIB',
    );
    expect(formatReviewTime('2026-08-17T10:00:00+07:00')).toBe(
      '17 Agt 2026, 10.00 WIB',
    );
  });
});
