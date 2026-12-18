'use client';

import { LoaderCircle, Plus } from 'lucide-react';
import { useRef, useState } from 'react';

import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import type { AssetDto } from '@/lib/cms/dto';

import { ASSET_ACCEPT } from './asset-rules';
import { useAssetUploads, useLatest } from './use-asset-uploads';

/**
 * Upload-first "add" control for a list of images: the editor picks one or more
 * files, they are uploaded, and only uploaded assets are handed to
 * `onUploaded`. A new row therefore never holds a placeholder id, which the
 * draft schema would reject on save.
 */
export function AssetUploadButton({
  label,
  remaining,
  onUploaded,
}: {
  label: string;
  /** Slots left in the list; files beyond it are not uploaded. */
  remaining: number;
  onUploaded: (assets: AssetDto[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { uploadFiles, isUploading, errors, lastUploaded } = useAssetUploads();
  const latestOnUploaded = useLatest(onUploaded);
  const [skipped, setSkipped] = useState(0);

  async function handleFiles(files: File[]) {
    if (files.length === 0) return;

    const accepted = files.slice(0, Math.max(remaining, 0));
    setSkipped(files.length - accepted.length);

    const assets = await uploadFiles(accepted);
    if (assets.length > 0) latestOnUploaded.current(assets);
  }

  const messages = [
    ...(skipped > 0
      ? [`${skipped} file tidak diunggah karena melebihi batas jumlah gambar.`]
      : []),
    ...errors,
  ];

  return (
    <div className='space-y-2'>
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={isUploading || remaining <= 0}
        onClick={() => inputRef.current?.click()}
      >
        {isUploading ? (
          <LoaderCircle
            aria-hidden='true'
            className='motion-safe:animate-spin'
          />
        ) : (
          <Plus aria-hidden='true' />
        )}
        {isUploading ? 'Mengunggah…' : label}
      </Button>

      <input
        ref={inputRef}
        type='file'
        accept={ASSET_ACCEPT}
        multiple
        hidden
        tabIndex={-1}
        aria-label={`Pilih file untuk ${label.toLowerCase()}`}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          void handleFiles(files);
        }}
      />

      <Typography
        as='p'
        font='satoshi'
        variant='c2'
        role='status'
        className='sr-only'
      >
        {isUploading
          ? 'Mengunggah gambar…'
          : lastUploaded > 0
            ? `${lastUploaded} gambar terunggah.`
            : ''}
      </Typography>

      <FieldError
        errors={
          messages.length > 0
            ? messages.map((message) => ({ message }))
            : undefined
        }
      />
    </div>
  );
}
