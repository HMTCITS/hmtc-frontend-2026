'use client';

import { type FormEvent, useId } from 'react';

import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export type ReviewActionDialogError = { message: string; details: string[] };

export type ReviewActionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  fieldLabel: string;
  placeholder?: string;
  confirmLabel: string;
  /** The note must contain text other than whitespace. */
  required?: boolean;
  maxLength: number;
  /** Controlled, so the parent can keep a note typed before a failed request. */
  value: string;
  onValueChange: (value: string) => void;
  pending?: boolean;
  /** A `validation_failed` response, shown inside the dialog. */
  error?: ReviewActionDialogError | null;
  onConfirm: (value: string) => void;
};

/**
 * Confirmation dialog with one note field, shared by every review action.
 * The confirm button stays disabled until the note satisfies the same rules as
 * the contract (trimmed, `required`, at most `maxLength`).
 */
export function ReviewActionDialog({
  open,
  onOpenChange,
  title,
  description,
  fieldLabel,
  placeholder,
  confirmLabel,
  required = false,
  maxLength,
  value,
  onValueChange,
  pending = false,
  error = null,
  onConfirm,
}: ReviewActionDialogProps) {
  const fieldId = useId();
  const hintId = useId();
  const counterId = useId();
  const errorId = useId();

  const missing = required && value.trim().length === 0;
  const tooLong = value.length > maxLength;
  const canConfirm = !pending && !missing && !tooLong;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canConfirm) onConfirm(value);
  }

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
            {title}
          </Typography>
        </DialogTitle>
        <DialogDescription>
          <Typography
            as='span'
            font='satoshi'
            variant='b4'
            className='text-muted-foreground'
          >
            {description}
          </Typography>
        </DialogDescription>

        <form noValidate onSubmit={handleSubmit} className='space-y-4'>
          <Field data-invalid={tooLong || error ? true : undefined}>
            <FieldLabel htmlFor={fieldId}>
              <Typography as='span' font='satoshi' weight='medium' variant='s4'>
                {fieldLabel}
              </Typography>
            </FieldLabel>
            <Textarea
              id={fieldId}
              rows={4}
              value={value}
              placeholder={placeholder}
              maxLength={maxLength}
              required={required}
              disabled={pending}
              aria-invalid={tooLong || error ? true : undefined}
              aria-describedby={[hintId, counterId, error ? errorId : null]
                .filter(Boolean)
                .join(' ')}
              onChange={(event) => onValueChange(event.target.value)}
            />
            <div className='flex items-start justify-between gap-3'>
              <Typography
                as='p'
                id={hintId}
                font='satoshi'
                variant='c2'
                className='text-muted-foreground'
              >
                {required ? 'Wajib diisi.' : 'Opsional, boleh dikosongkan.'}
              </Typography>
              <Typography
                as='p'
                id={counterId}
                font='satoshi'
                variant='c2'
                className={cn(
                  'shrink-0 tabular-nums',
                  tooLong ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {value.length}/{maxLength} karakter
              </Typography>
            </div>
          </Field>

          {error ? (
            <div
              id={errorId}
              role='alert'
              className='rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2'
            >
              <Typography
                as='p'
                font='satoshi'
                variant='b4'
                className='text-destructive'
              >
                {error.message}
              </Typography>
              {error.details.length > 0 ? (
                <ul className='mt-1 list-disc pl-5'>
                  {error.details.map((detail) => (
                    <li key={detail}>
                      <Typography
                        as='span'
                        font='satoshi'
                        variant='c2'
                        className='text-destructive'
                      >
                        {detail}
                      </Typography>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Batal
            </Button>
            <Button type='submit' disabled={!canConfirm}>
              {pending ? 'Memproses…' : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
