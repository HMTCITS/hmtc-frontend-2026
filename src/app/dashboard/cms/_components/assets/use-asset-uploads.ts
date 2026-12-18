'use client';

import { useEffect, useRef, useState } from 'react';

import { useUploadAsset } from '@/hooks/api/cms/useUploadAsset';
import type { AssetDto } from '@/lib/cms/dto';
import type { CmsErrorCode } from '@/lib/cms/errors';
import { CmsClientError } from '@/lib/cms-client';

import { checkAssetFile } from './asset-rules';

/** Failures that every following file would hit as well. */
const STOP_CODES: ReadonlySet<CmsErrorCode> = new Set<CmsErrorCode>([
  'unauthenticated',
  'forbidden',
  'editing_disabled',
  'bad_origin',
  'rate_limited',
]);

function describeUploadError(error: unknown): string {
  if (error instanceof CmsClientError) {
    return error.code === 'unauthenticated'
      ? 'Sesi berakhir. Masuk lagi, lalu unggah ulang.'
      : error.message;
  }

  return 'Upload gagal. Periksa koneksi, lalu coba lagi.';
}

/**
 * The latest value of something a pending upload will call when it finishes.
 * By then the parent may have re-rendered with a newer block (the editor kept
 * typing), and calling the callback from when the upload started would write
 * the older block back.
 */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

/**
 * Uploads files one after another through `POST /api/cms/assets`.
 *
 * One at a time keeps the order the editor picked. A file that fails does not
 * stop the others, unless the failure (session, role) would repeat for every
 * file. Errors are kept until the next upload starts.
 *
 * If the component unmounts first (its gallery row or block was removed), the
 * remaining files are not sent and nothing is returned: the caller's callbacks
 * still hold the block from before the removal and would write it back.
 */
export function useAssetUploads() {
  const { mutateAsync } = useUploadAsset();
  const [isUploading, setIsUploading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [lastUploaded, setLastUploaded] = useState(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function uploadFiles(
    files: readonly File[],
    title?: string,
  ): Promise<AssetDto[]> {
    const uploaded: AssetDto[] = [];
    const problems: string[] = [];
    // With one file the message is enough; with several it names the file.
    const report = (file: File, message: string) =>
      problems.push(files.length > 1 ? `${file.name}: ${message}` : message);

    setErrors([]);
    setLastUploaded(0);
    setIsUploading(true);

    try {
      for (const file of files) {
        if (!mounted.current) break;

        const rejected = checkAssetFile(file);
        if (rejected) {
          report(file, rejected);
          continue;
        }

        try {
          const { asset } = await mutateAsync({ file, title });
          uploaded.push(asset);
        } catch (error) {
          report(file, describeUploadError(error));
          if (error instanceof CmsClientError && STOP_CODES.has(error.code)) {
            break;
          }
        }
      }
    } finally {
      setIsUploading(false);
      setErrors(problems);
      setLastUploaded(uploaded.length);
    }

    return mounted.current ? uploaded : [];
  }

  return { uploadFiles, isUploading, errors, lastUploaded };
}
