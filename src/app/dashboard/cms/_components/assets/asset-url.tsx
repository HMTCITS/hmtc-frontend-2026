'use client';

import { createContext, type ReactNode, useContext } from 'react';

/**
 * Public base URL of the Directus asset endpoint. CMS media is public
 * (decision Q10), so the browser may load it directly.
 *
 * `DIRECTUS_URL` cannot be used here: it is server-only and may be an internal
 * Docker address. Production needs no setting; a local Directus sets
 * `NEXT_PUBLIC_DIRECTUS_ASSET_URL=http://localhost:8055/assets`.
 */
const ASSET_BASE_URL = (
  process.env.NEXT_PUBLIC_DIRECTUS_ASSET_URL ||
  'https://directus.hmtc-its.com/assets'
).replace(/\/+$/, '');

export function directusAssetUrl(assetId: string): string {
  return `${ASSET_BASE_URL}/${encodeURIComponent(assetId)}`;
}

export type ResolveAssetUrl = (assetId: string) => string;

const AssetUrlContext = createContext<ResolveAssetUrl>(directusAssetUrl);

/**
 * Overrides how previews turn an asset uuid into an image URL, the way
 * `BlockRenderContext.resolveAssetUrl` does for the renderers. The sandbox uses
 * it to map demo uuids to local files; the editor needs no provider.
 */
export function AssetUrlProvider({
  resolveAssetUrl,
  children,
}: {
  resolveAssetUrl: ResolveAssetUrl;
  children: ReactNode;
}) {
  return (
    <AssetUrlContext.Provider value={resolveAssetUrl}>
      {children}
    </AssetUrlContext.Provider>
  );
}

export function useAssetUrl(): ResolveAssetUrl {
  return useContext(AssetUrlContext);
}
