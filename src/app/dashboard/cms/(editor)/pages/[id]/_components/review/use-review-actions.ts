import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { PageDetail } from '@/lib/cms/dto';
import { cmsFetch } from '@/lib/cms-client';
import { cmsKeys } from '@/lib/query-keys';

import type { ReviewPanelAction } from './review-actions';

export type ReviewActionInput = {
  action: ReviewPanelAction;
  /** `page.updatedAt` as last seen; a mismatch returns `409 stale_write`. */
  expectedUpdatedAt: string;
  /** Comment (submit, request changes) or change note (publish), as typed. */
  note: string;
};

/**
 * Send one review action to its Route Handler.
 *
 * The note is trimmed here, as the contract does. A blank optional note is left
 * out of the body rather than sent as an empty string.
 */
export function sendReviewAction(
  pageId: string,
  { action, expectedUpdatedAt, note }: ReviewActionInput,
): Promise<{ page: PageDetail }> {
  const params = { id: pageId };
  const text = note.trim();

  switch (action) {
    case 'submit':
      return cmsFetch('submitPage', {
        params,
        body: { expectedUpdatedAt, comment: text || undefined },
      });
    case 'request_changes':
      return cmsFetch('requestChanges', {
        params,
        body: { expectedUpdatedAt, comment: text },
      });
    case 'publish':
      return cmsFetch('publishPage', {
        params,
        body: { expectedUpdatedAt, changeNote: text || undefined },
      });
  }
}

/**
 * Re-fetch every page query: lists, details and revisions.
 *
 * The detail query key is chosen by the editor screen (#224), so this
 * invalidates the whole `cmsKeys.pages()` scope instead of writing to a guessed
 * key.
 */
export function useRefreshPages() {
  const queryClient = useQueryClient();

  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: cmsKeys.pages() }),
    [queryClient],
  );
}

/**
 * Submit, request changes or publish, then refresh every page query.
 *
 * Feedback (toasts, the dialog error) is left to the caller, as in
 * `useCreatePage`: a `422 validation_failed` belongs in the dialog.
 */
export function useReviewActions(pageId: string) {
  const refreshPages = useRefreshPages();

  return useMutation({
    mutationFn: (input: ReviewActionInput) => sendReviewAction(pageId, input),
    onSuccess: () => refreshPages(),
  });
}
