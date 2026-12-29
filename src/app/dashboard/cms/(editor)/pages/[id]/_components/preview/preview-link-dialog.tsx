'use client';

import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';

import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

import { formatReviewTime } from '../review/review-timeline';
import { BearerLinkWarning } from './bearer-link-warning';

export type CreatedPreviewLink = { url: string; expiresAt: string };

export type PreviewLinkDialogProps = {
  /** The link just minted; `null` once the dialog has been dismissed. */
  link: CreatedPreviewLink | null;
  onClose: () => void;
};

/**
 * Shows a freshly minted preview URL exactly once. The token exists only in
 * this dialog's props: closing it drops the URL, and the API never returns it
 * again.
 */
export function PreviewLinkDialog({ link, onClose }: PreviewLinkDialogProps) {
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      toast.success('URL preview disalin');
    } catch {
      // No clipboard permission (or no secure context): select the text so a
      // manual copy is one keystroke away.
      inputRef.current?.select();
      toast.error('Gagal menyalin otomatis', {
        description: 'URL sudah dipilih. Salin secara manual (Ctrl/⌘ + C).',
      });
    }
  }

  return (
    <Dialog
      open={link !== null}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogTitle>
          <Typography
            as='span'
            font='satoshi'
            weight='semibold'
            variant='h4'
            className='text-foreground'
          >
            Link preview dibuat
          </Typography>
        </DialogTitle>
        <DialogDescription>
          <Typography
            as='span'
            font='satoshi'
            variant='b4'
            className='text-muted-foreground'
          >
            URL ini hanya ditampilkan sekali. Salin sekarang; setelah dialog
            ditutup, URL tidak bisa dilihat lagi.
          </Typography>
        </DialogDescription>

        {link ? (
          <div className='space-y-4'>
            <div className='space-y-2'>
              <label htmlFor={fieldId}>
                <Typography
                  as='span'
                  font='satoshi'
                  weight='medium'
                  variant='s4'
                  className='text-foreground'
                >
                  URL preview
                </Typography>
              </label>
              <div className='flex gap-2'>
                <Input
                  ref={inputRef}
                  id={fieldId}
                  readOnly
                  value={link.url}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button type='button' onClick={() => void copy()}>
                  {copied ? 'Tersalin' : 'Salin'}
                </Button>
              </div>
              <Typography
                as='p'
                font='satoshi'
                variant='c2'
                className='text-muted-foreground'
              >
                Berlaku sampai{' '}
                <time dateTime={link.expiresAt}>
                  {formatReviewTime(link.expiresAt)}
                </time>
                .
              </Typography>
            </div>
            <BearerLinkWarning />
          </div>
        ) : null}

        <DialogFooter>
          {link ? (
            <Button type='button' variant='outline' asChild>
              <a href={link.url} target='_blank' rel='noopener noreferrer'>
                Buka di tab baru
              </a>
            </Button>
          ) : null}
          <Button
            type='button'
            variant='outline'
            onClick={() => {
              setCopied(false);
              onClose();
            }}
          >
            Selesai
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
