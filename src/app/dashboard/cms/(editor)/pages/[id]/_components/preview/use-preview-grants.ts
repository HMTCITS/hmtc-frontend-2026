import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { PREVIEW_GRANT_DEFAULT_TTL_HOURS } from '@/lib/cms/vocab';
import { cmsFetch, cmsQuery } from '@/lib/cms-client';
import { cmsKeys } from '@/lib/query-keys';

/** Grants of one page, including expired and revoked ones. */
export function usePreviewGrants(pageId: string) {
  return useQuery(
    cmsQuery('listPreviewGrants', cmsKeys.previewGrants(pageId), {
      params: { id: pageId },
    }),
  );
}

/**
 * Mint a bearer link (C5). The response carries the only copy of the token, so
 * it is returned to the caller and never written to the query cache.
 *
 * Minting may snapshot the working copy as a new revision, so the whole page
 * detail scope (detail, revisions, grants) is re-fetched.
 */
export function useCreatePreviewGrant(pageId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () =>
      cmsFetch('createPreviewGrant', {
        params: { id: pageId },
        body: { ttlHours: PREVIEW_GRANT_DEFAULT_TTL_HOURS },
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: cmsKeys.pageDetail(pageId) }),
  });
}

export function useRevokePreviewGrant(pageId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (grantId: string) =>
      cmsFetch('revokePreviewGrant', { params: { grantId } }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: cmsKeys.previewGrants(pageId),
      }),
  });
}
