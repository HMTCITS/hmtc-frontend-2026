'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { type ComponentType, useEffect, useRef, useState } from 'react';

import {
  CmsError as CmsErrorState,
  CmsLoading,
} from '@/app/dashboard/cms/_components/cms-states';
import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PageDetail, SessionUser } from '@/lib/cms/dto';
import type { InvalidBlock } from '@/lib/cms/errors';
import { CmsClientError, cmsFetch, cmsQuery } from '@/lib/cms-client';
import {
  type Block,
  BLOCK_LIMITS,
  BLOCK_META,
  BLOCK_TYPES,
  blockSchema,
  type BlockType,
  createBlock,
  moveBlock,
} from '@/lib/directus/blocks';
import { cmsKeys } from '@/lib/query-keys';

import { BLOCK_FORMS } from '../../../_components/blocks';
import { PageStatusBadge } from '../../../_components/page-status-badge';
import { PreviewPanel } from './_components/preview';
import { ReviewPanel } from './_components/review';
import { formatReviewTime } from './_components/review/review-timeline';
import { RevisionsPanel } from './_components/revisions';

function BlockEditor({
  block,
  disabled,
  onChange,
}: {
  block: Block;
  disabled: boolean;
  onChange: (block: Block) => void;
}) {
  // The registry pairs every block type with its own form, but TypeScript
  // cannot follow that link through a union-typed key.
  const Form = BLOCK_FORMS[block.type] as ComponentType<{
    value: Block;
    disabled: boolean;
    onChange: (block: Block) => void;
  }>;
  return <Form value={block} disabled={disabled} onChange={onChange} />;
}

function blockTypeLabel(type: BlockType): string {
  return BLOCK_META[type].label;
}

export type PageEditorProps = {
  id: string;
  /** From `requireEditorSession()`. Labels and hides only; the server decides. */
  currentUserId: string;
  isAdmin: boolean;
  memberships: SessionUser['memberships'];
};

export function PageEditor({
  id,
  currentUserId,
  isAdmin,
  memberships,
}: PageEditorProps) {
  const queryClient = useQueryClient();
  // Scoped to `pageDetail(id)`, the key that saves and the panels invalidate.
  const detailOptions = cmsQuery('getPage', cmsKeys.pageDetail(id), {
    params: { id },
  });
  const detailQuery = useQuery(detailOptions);
  const page = detailQuery.data?.page;
  const [title, setTitle] = useState('');
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<string | null>(
    null,
  );
  const [isDirty, setIsDirty] = useState(false);
  /** Counts local edits, to notice one made while a save is on its way. */
  const editCount = useRef(0);
  const [staleWrite, setStaleWrite] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveInvalidBlocks, setSaveInvalidBlocks] = useState<InvalidBlock[]>(
    [],
  );

  useEffect(() => {
    if (!page || isDirty) return;
    const parsed = page.blocks.flatMap((value) => {
      const result = blockSchema.safeParse(value);
      return result.success ? [result.data] : [];
    });
    setTitle(page.title);
    setBlocks(parsed);
    setExpectedUpdatedAt(page.updatedAt);
  }, [page, isDirty]);

  const saveMutation = useMutation({
    mutationFn: ({
      body,
    }: {
      body: { expectedUpdatedAt: string; title: string; blocks: Block[] };
      editCountAtSave: number;
    }) => cmsFetch('savePage', { params: { id }, body }),
    onSuccess: ({ page: savedPage }, { editCountAtSave }) => {
      // The cache must hold the saved page before `isDirty` clears: the effect
      // above then copies the cached page into the form, and an older one would
      // bring back the content from before the save.
      queryClient.setQueryData(detailOptions.queryKey, { page: savedPage });
      setExpectedUpdatedAt(savedPage.updatedAt);
      // An edit that landed during the save (an upload that just finished) is
      // not in the response, so it stays on screen as an unsaved change.
      if (editCount.current === editCountAtSave) setIsDirty(false);
      setStaleWrite(false);
      setSaveMessage('Perubahan berhasil disimpan.');
      setSaveInvalidBlocks([]);
      // Not awaited: a mutation stays pending until `onSuccess` settles, which
      // would keep the editor locked during the re-fetch.
      void queryClient.invalidateQueries({ queryKey: cmsKeys.pageDetail(id) });
      void queryClient.invalidateQueries({ queryKey: cmsKeys.pageLists() });
    },
    onError: (error) => {
      if (error instanceof CmsClientError) {
        setSaveInvalidBlocks(error.body.error.invalidBlocks ?? []);
      }
      if (error instanceof CmsClientError && error.code === 'stale_write') {
        setStaleWrite(true);
        return;
      }
      setSaveMessage(
        error instanceof Error ? error.message : 'Perubahan gagal disimpan.',
      );
    },
  });

  /**
   * Take over the page returned by a review action or a restore. The panels
   * work on the saved page, so this replaces what is on screen; the restore
   * dialog warns about unsaved edits first.
   */
  function showPage(next: PageDetail) {
    queryClient.setQueryData(detailOptions.queryKey, { page: next });
    setIsDirty(false);
    setStaleWrite(false);
    setSaveMessage(null);
    setSaveInvalidBlocks([]);
  }

  async function reloadLatest() {
    setIsDirty(false);
    setStaleWrite(false);
    setSaveMessage(null);
    setSaveInvalidBlocks([]);
    await detailQuery.refetch();
  }

  function markEdited() {
    editCount.current += 1;
    setIsDirty(true);
    setSaveMessage(null);
    setSaveInvalidBlocks([]);
  }

  function updateBlock(index: number, next: Block) {
    setBlocks((current) =>
      current.map((block, blockIndex) => (blockIndex === index ? next : block)),
    );
    markEdited();
  }

  function addBlock(type: BlockType) {
    setBlocks((current) => [...current, createBlock(type)]);
    markEdited();
  }

  function removeBlock(index: number) {
    setBlocks((current) =>
      current.filter((_, blockIndex) => blockIndex !== index),
    );
    markEdited();
  }

  function reorderBlock(from: number, to: number) {
    setBlocks((current) => moveBlock(current, from, to));
    markEdited();
  }

  if (detailQuery.isPending) return <CmsLoading rows={4} />;

  // A failed background re-fetch keeps the page that is already open.
  if (!page) {
    const error = detailQuery.error;
    if (error instanceof CmsClientError && error.code === 'forbidden') {
      return (
        <CmsErrorState
          message={error.message}
          onRetry={() => void detailQuery.refetch()}
        />
      );
    }
    return (
      <CmsErrorState
        message={error instanceof Error ? error.message : undefined}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const readOnly = !page.allowedActions.includes('edit');
  const locked = readOnly || saveMutation.isPending;
  // Only a block the editor could not read (`index >= 0`) blocks saving: it is
  // missing from the form, so saving would delete it. A page-level problem
  // (`index: -1`, e.g. no hero) can only be fixed by editing and saving. It
  // describes the stored page, so it is hidden once there are local edits.
  const invalidBlocks = [
    ...page.invalidBlocks.filter((block) => block.index >= 0 || !isDirty),
    ...saveInvalidBlocks,
  ];
  const hasUnreadableBlocks = invalidBlocks.some((block) => block.index >= 0);
  const canSave =
    !readOnly &&
    !hasUnreadableBlocks &&
    title.trim() !== '' &&
    isDirty &&
    expectedUpdatedAt !== null &&
    !saveMutation.isPending;
  const canRevokeOthers =
    isAdmin ||
    memberships.some(
      ({ departmentId, role }) =>
        departmentId === page.departmentId && role === 'publisher',
    );
  // Submitting, publishing and previewing use the saved page. Submitting also
  // locks the form, which would strand unsaved edits.
  const unsavedReason = saveMutation.isPending
    ? 'Tunggu sampai perubahan selesai disimpan.'
    : isDirty
      ? 'Simpan perubahan terlebih dahulu.'
      : undefined;
  const previewBlockedReason =
    unsavedReason ??
    (hasUnreadableBlocks ? 'Halaman punya block yang tidak valid.' : undefined);

  return (
    <div className='space-y-6'>
      <header className='space-y-3'>
        <div className='flex flex-wrap items-center gap-3'>
          <Typography
            as='h1'
            font='satoshi'
            weight='semibold'
            variant='j2'
            className='text-foreground'
          >
            {page.title}
          </Typography>
          <PageStatusBadge status={page.status} />
        </div>
        <Typography
          as='p'
          font='satoshi'
          variant='b4'
          className='text-muted-foreground'
        >
          {page.path} · Edisi {page.editionYear}
        </Typography>
        {readOnly ? (
          <div
            role='status'
            className='rounded-md border border-border bg-muted p-3'
          >
            <Typography
              as='p'
              font='satoshi'
              variant='b4'
              className='text-muted-foreground'
            >
              {page.status === 'in_review'
                ? 'Halaman sedang dalam review dan hanya dapat dibaca.'
                : page.status === 'archived'
                  ? 'Halaman sudah diarsipkan dan hanya dapat dibaca.'
                  : 'Kamu tidak punya akses edit untuk halaman ini.'}
            </Typography>
          </div>
        ) : null}
      </header>

      {invalidBlocks.length > 0 ? (
        <section
          aria-labelledby='invalid-blocks-heading'
          className='space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-4'
        >
          <Typography
            as='h2'
            id='invalid-blocks-heading'
            font='satoshi'
            weight='medium'
            variant='s3'
            className='text-destructive'
          >
            {hasUnreadableBlocks
              ? 'Ada block yang tidak valid dari server'
              : 'Halaman belum lengkap'}
          </Typography>
          <ul className='space-y-2'>
            {invalidBlocks.map((invalid, index) => (
              <li
                key={`${invalid.index}-${invalid.type ?? 'page'}-${index}`}
                role='alert'
                className='rounded-md border border-destructive/20 bg-background p-3'
              >
                <Typography
                  as='p'
                  font='satoshi'
                  weight='medium'
                  variant='b4'
                  className='text-foreground'
                >
                  {invalid.index < 0
                    ? 'Masalah halaman'
                    : `Block ${invalid.index + 1}${invalid.type ? ` · ${invalid.type}` : ''}`}
                </Typography>
                <Typography
                  as='p'
                  font='satoshi'
                  variant='c1'
                  className='text-muted-foreground'
                >
                  {invalid.reason}
                </Typography>
              </li>
            ))}
          </ul>
          {hasUnreadableBlocks ? (
            <Typography
              as='p'
              font='satoshi'
              variant='c1'
              className='text-muted-foreground'
            >
              Simpan dinonaktifkan agar block yang belum dapat dibaca tidak
              terhapus dari working copy.
            </Typography>
          ) : null}
        </section>
      ) : null}

      {staleWrite ? (
        <section
          role='alert'
          className='flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-4'
        >
          <Typography
            as='p'
            font='satoshi'
            variant='b4'
            className='text-foreground'
          >
            Halaman sudah diubah orang lain. Perubahan lokal tetap tersimpan di
            layar.
          </Typography>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => void reloadLatest()}
          >
            <RefreshCw aria-hidden='true' />
            Muat ulang
          </Button>
        </section>
      ) : null}

      {saveMessage ? (
        <Typography
          as='p'
          role={saveMutation.isError ? 'alert' : 'status'}
          font='satoshi'
          variant='b4'
          className={
            saveMutation.isError ? 'text-destructive' : 'text-muted-foreground'
          }
        >
          {saveMessage}
        </Typography>
      ) : null}

      <div className='grid items-start gap-6 xl:grid-cols-3'>
        <div className='min-w-0 space-y-6 xl:col-span-2'>
          <div className='space-y-2'>
            <Label htmlFor='page-title'>Judul halaman</Label>
            <Input
              id='page-title'
              value={title}
              maxLength={255}
              required
              disabled={locked}
              aria-invalid={title.trim() === '' ? true : undefined}
              aria-describedby={
                title.trim() === '' ? 'page-title-error' : undefined
              }
              onChange={(event) => {
                setTitle(event.target.value);
                markEdited();
              }}
            />
            {title.trim() === '' ? (
              <Typography
                as='p'
                id='page-title-error'
                font='satoshi'
                variant='c1'
                className='text-destructive'
              >
                Judul halaman wajib diisi.
              </Typography>
            ) : null}
          </div>

          <section aria-labelledby='blocks-heading' className='space-y-4'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <Typography
                as='h2'
                id='blocks-heading'
                font='satoshi'
                weight='medium'
                variant='h3'
                className='text-foreground'
              >
                Susunan block
              </Typography>
              <div className='flex flex-wrap gap-2'>
                {BLOCK_TYPES.map((type) => {
                  const isSingletonPresent =
                    BLOCK_META[type].singleton &&
                    blocks.some((block) => block.type === type);
                  return (
                    <Button
                      key={type}
                      type='button'
                      size='sm'
                      variant='outline'
                      disabled={
                        locked ||
                        isSingletonPresent ||
                        blocks.length >= BLOCK_LIMITS.blocksPerPage
                      }
                      onClick={() => addBlock(type)}
                    >
                      <Plus aria-hidden='true' />
                      Tambah {blockTypeLabel(type)}
                    </Button>
                  );
                })}
              </div>
            </div>

            {blocks.length === 0 ? (
              <div className='rounded-md border border-dashed border-border p-6'>
                <Typography
                  as='p'
                  font='satoshi'
                  variant='b4'
                  className='text-muted-foreground'
                >
                  Belum ada block yang dapat diedit.
                </Typography>
              </div>
            ) : null}

            <ol className='space-y-4'>
              {blocks.map((block, index) => (
                <li
                  key={block.id}
                  className='rounded-lg border border-border bg-card p-4 sm:p-5'
                >
                  <div className='mb-4 flex flex-wrap items-center justify-between gap-3'>
                    <Typography
                      as='h3'
                      font='satoshi'
                      weight='medium'
                      variant='s3'
                      className='text-foreground'
                    >
                      {index + 1}. {blockTypeLabel(block.type)}
                    </Typography>
                    <div className='flex gap-2'>
                      <Button
                        type='button'
                        size='icon'
                        variant='outline'
                        aria-label={`Pindahkan ${blockTypeLabel(block.type)} ke atas`}
                        disabled={locked || index === 0}
                        onClick={() => reorderBlock(index, index - 1)}
                      >
                        <ArrowUp aria-hidden='true' />
                      </Button>
                      <Button
                        type='button'
                        size='icon'
                        variant='outline'
                        aria-label={`Pindahkan ${blockTypeLabel(block.type)} ke bawah`}
                        disabled={locked || index === blocks.length - 1}
                        onClick={() => reorderBlock(index, index + 1)}
                      >
                        <ArrowDown aria-hidden='true' />
                      </Button>
                      <Button
                        type='button'
                        size='icon'
                        variant='outline'
                        aria-label={`Hapus ${blockTypeLabel(block.type)}`}
                        disabled={locked || blocks.length <= 1}
                        onClick={() => removeBlock(index)}
                      >
                        <Trash2 aria-hidden='true' />
                      </Button>
                    </div>
                  </div>
                  <BlockEditor
                    block={block}
                    disabled={locked}
                    onChange={(next) => updateBlock(index, next)}
                  />
                </li>
              ))}
            </ol>
          </section>

          <footer className='space-y-3 border-t border-border pt-4'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <Typography
                as='p'
                font='satoshi'
                variant='c1'
                className='text-muted-foreground'
              >
                {isDirty
                  ? 'Ada perubahan yang belum disimpan.'
                  : `Terakhir diubah: ${formatReviewTime(page.updatedAt)}`}
              </Typography>
              <div className='flex flex-wrap gap-2'>
                <Button
                  type='button'
                  disabled={!canSave}
                  onClick={() => {
                    if (!expectedUpdatedAt) return;
                    setSaveMessage(null);
                    saveMutation.mutate({
                      body: { expectedUpdatedAt, title: title.trim(), blocks },
                      editCountAtSave: editCount.current,
                    });
                  }}
                >
                  <Save aria-hidden='true' />
                  {saveMutation.isPending ? 'Menyimpan…' : 'Simpan perubahan'}
                </Button>
              </div>
            </div>
          </footer>
        </div>

        <aside
          aria-label='Review, preview, dan revisi'
          className='min-w-0 space-y-6'
        >
          <ReviewPanel
            page={page}
            currentUserId={currentUserId}
            blockedReason={unsavedReason}
            onPageChange={showPage}
          />
          <PreviewPanel
            page={page}
            currentUserId={currentUserId}
            canRevokeOthers={canRevokeOthers}
            blockedReason={previewBlockedReason}
          />
          <RevisionsPanel
            page={page}
            currentUserId={currentUserId}
            onPageChange={showPage}
          />
        </aside>
      </div>
    </div>
  );
}
