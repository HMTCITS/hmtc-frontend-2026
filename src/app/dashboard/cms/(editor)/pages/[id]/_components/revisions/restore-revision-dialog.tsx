'use client';

import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import type { RevisionSummary } from '@/lib/cms/dto';

export type RestoreRevisionDialogProps = {
  /** The revision to restore; kept while the dialog closes. */
  revision: RevisionSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending?: boolean;
  onConfirm: (revision: RevisionSummary) => void;
};

/**
 * Confirmation before a restore. It spells out the three C8 guarantees, so the
 * editor knows the live page and the history are safe, and that unsaved edits
 * in the open editor are not.
 */
export function RestoreRevisionDialog({
  revision,
  open,
  onOpenChange,
  pending = false,
  onConfirm,
}: RestoreRevisionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>
          <Typography
            as='span'
            font='satoshi'
            weight='semibold'
            variant='h4'
            className='text-foreground'
          >
            Pulihkan revisi #{revision?.revisionNumber}?
          </Typography>
        </DialogTitle>
        <DialogDescription>
          <Typography
            as='span'
            font='satoshi'
            variant='b4'
            className='text-muted-foreground'
          >
            Isi revisi ini akan menggantikan isi halaman yang sedang diedit, dan
            status halaman menjadi Draft.
          </Typography>
        </DialogDescription>

        <ul className='list-disc space-y-1 pl-5'>
          {[
            'Halaman publik tidak berubah sampai halaman dipublikasikan lagi.',
            'Riwayat revisi tetap utuh; tidak ada revisi yang dihapus.',
            'Perubahan yang belum disimpan di editor akan hilang.',
          ].map((line) => (
            <li key={line}>
              <Typography
                as='span'
                font='satoshi'
                variant='b4'
                className='text-foreground'
              >
                {line}
              </Typography>
            </li>
          ))}
        </ul>

        <DialogFooter>
          <Button
            type='button'
            variant='outline'
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type='button'
            disabled={pending || revision === null}
            onClick={() => {
              if (revision) onConfirm(revision);
            }}
          >
            {pending ? 'Memulihkan…' : 'Pulihkan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
