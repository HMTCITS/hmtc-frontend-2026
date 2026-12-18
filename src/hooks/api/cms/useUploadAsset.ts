import { useMutation } from '@tanstack/react-query';

import { cmsFetch } from '@/lib/cms-client';

export type UploadAssetInput = {
  file: File;
  /** Stored as the Directus file title. The server falls back to the file name. */
  title?: string;
};

/**
 * Upload one image into the Directus "Public Assets" folder
 * (`POST /api/cms/assets`).
 *
 * Nothing is invalidated: the contract has no asset list to refresh, and an
 * uploaded asset only reaches a page once the editor saves the block that holds
 * its id. Feedback is left to the caller, as with `useCreatePage`.
 */
export function useUploadAsset() {
  return useMutation({
    mutationFn: ({ file, title }: UploadAssetInput) => {
      const body = new FormData();
      body.set('file', file, file.name);

      const trimmed = title?.trim();
      if (trimmed) body.set('title', trimmed);

      return cmsFetch('uploadAsset', { body });
    },
  });
}

export type UseUploadAssetResult = ReturnType<typeof useUploadAsset>;
