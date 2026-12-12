import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { cmsFetch, cmsQuery } from '@/lib/cms-client';
import { cmsKeys } from '@/lib/query-keys';

/** Snapshots of one page, newest first (`GET …/revisions`). */
export function useRevisions(pageId: string) {
  return useQuery(
    cmsQuery('listRevisions', cmsKeys.revisions(pageId), {
      params: { id: pageId },
    }),
  );
}

export type RestoreRevisionInput = {
  revisionId: string;
  /** `page.updatedAt` as last seen; a mismatch returns `409 stale_write`. */
  expectedUpdatedAt: string;
};

/**
 * Restore a snapshot into the working copy as a draft (C8), then re-fetch
 * every page query: the working copy, its status and `allowedActions` change.
 *
 * Feedback is left to the caller, as in `useReviewActions`.
 */
export function useRestoreRevision(pageId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ revisionId, expectedUpdatedAt }: RestoreRevisionInput) =>
      cmsFetch('restoreRevision', {
        params: { id: pageId, revisionId },
        body: { expectedUpdatedAt },
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: cmsKeys.pages() }),
  });
}
