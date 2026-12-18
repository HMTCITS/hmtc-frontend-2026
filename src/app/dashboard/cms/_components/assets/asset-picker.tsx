'use client';

import { LoaderCircle, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';

import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import {
  FieldDescription,
  FieldError,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';

import type { FieldBinding } from '../blocks/use-block-form';
import { AssetPreview } from './asset-preview';
import { ASSET_ACCEPT, ASSET_RULES_HINT } from './asset-rules';
import { useAssetUploads, useLatest } from './use-asset-uploads';

const CHANGED_DURING_UPLOAD =
  'Gambar di sini berubah selama upload, jadi file baru tidak dipasang. Unggah ulang.';

type AssetPickerProps = FieldBinding & {
  /** Legend of the field, e.g. "Gambar". */
  label: string;
  value: string | undefined;
  onValueChange: (assetId: string | undefined) => void;
  /** Defaults to the accepted types and size limit. */
  hint?: string;
  /** Offers a remove button for an optional image. */
  optional?: boolean;
  /** Stored as the Directus file title, e.g. the alt text. */
  uploadTitle?: string;
  /**
   * Names the image inside the button labels, e.g. "gambar 2" in a gallery
   * row, so several pickers on one screen stay distinguishable.
   */
  itemName?: string;
};

/**
 * Image field of a block form (task C5): preview of the chosen asset, upload or
 * replace through `POST /api/cms/assets`, and remove for an optional image.
 *
 * The contract has no asset list, so the editor picks an image by uploading
 * it. A value the form cannot preview (for example a path saved before assets
 * were uuids) is kept as it is and the schema error is shown, so opening a
 * block never rewrites it silently.
 */
export function AssetPicker({
  id,
  error,
  onFocus,
  onBlur,
  label,
  value,
  onValueChange,
  hint = ASSET_RULES_HINT,
  optional = false,
  uploadTitle,
  itemName = 'gambar',
}: AssetPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { uploadFiles, isUploading, errors, lastUploaded } = useAssetUploads();
  const latestOnValueChange = useLatest(onValueChange);
  const latestValue = useLatest(value);
  const [changedDuringUpload, setChangedDuringUpload] = useState(false);

  const messages = [
    ...errors,
    ...(changedDuringUpload ? [CHANGED_DURING_UPLOAD] : []),
    ...(error ? [error] : []),
  ];
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hintId, messages.length > 0 && errorId]
    .filter(Boolean)
    .join(' ');

  async function handleFiles(files: File[]) {
    const [file] = files;
    if (!file) return;

    setChangedDuringUpload(false);
    const startedWith = value;
    const [asset] = await uploadFiles([file], uploadTitle);
    if (!asset) return;

    // List rows are keyed by position, so after a move, or a removal above it,
    // this picker shows a different row. The upload belongs to the image it was
    // started for and is not put on whatever row is here now.
    if (latestValue.current !== startedWith) {
      setChangedDuringUpload(true);
      return;
    }

    latestOnValueChange.current(asset.id);
  }

  return (
    <FieldSet className='min-w-0 gap-2'>
      <FieldLegend variant='label' className='mb-2'>
        {label}
      </FieldLegend>

      <AssetPreview assetId={value} alt={`Pratinjau ${itemName}`} />

      <div className='flex flex-wrap gap-2'>
        <Button
          id={id}
          type='button'
          variant='outline'
          size='sm'
          disabled={isUploading}
          aria-invalid={messages.length > 0 ? true : undefined}
          aria-describedby={describedBy}
          onFocus={onFocus}
          onBlur={onBlur}
          onClick={() => inputRef.current?.click()}
        >
          {isUploading ? (
            <LoaderCircle
              aria-hidden='true'
              className='motion-safe:animate-spin'
            />
          ) : (
            <Upload aria-hidden='true' />
          )}
          {isUploading
            ? 'Mengunggah…'
            : `${value ? 'Ganti' : 'Unggah'} ${itemName}`}
        </Button>

        {optional && value ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={isUploading}
            onClick={() => onValueChange(undefined)}
          >
            <X aria-hidden='true' />
            Hapus {itemName}
          </Button>
        ) : null}
      </div>

      <input
        ref={inputRef}
        type='file'
        accept={ASSET_ACCEPT}
        hidden
        tabIndex={-1}
        aria-label={`Pilih file ${itemName}`}
        onChange={(event) => {
          // Copied before the reset below empties the list, and reset so the
          // same file can be chosen again after a failed upload.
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
          ? `Mengunggah ${itemName}…`
          : lastUploaded > 0 && !changedDuringUpload
            ? `${itemName} terunggah.`
            : ''}
      </Typography>

      <FieldDescription id={hintId}>{hint}</FieldDescription>
      <FieldError
        id={errorId}
        errors={
          messages.length > 0
            ? messages.map((message) => ({ message }))
            : undefined
        }
      />
    </FieldSet>
  );
}
