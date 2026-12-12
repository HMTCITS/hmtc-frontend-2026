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

export type RevokeGrantDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending?: boolean;
  onConfirm: () => void;
};

/** Confirmation before revoking a preview link. */
export function RevokeGrantDialog({
  open,
  onOpenChange,
  pending = false,
  onConfirm,
}: RevokeGrantDialogProps) {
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
            Cabut link preview?
          </Typography>
        </DialogTitle>
        <DialogDescription>
          <Typography
            as='span'
            font='satoshi'
            variant='b4'
            className='text-muted-foreground'
          >
            Link langsung berhenti bekerja untuk siapa pun yang memegangnya.
            Pencabutan tidak bisa dibatalkan; buat link baru bila masih perlu.
          </Typography>
        </DialogDescription>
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
            variant='destructive'
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? 'Mencabut…' : 'Cabut link'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
