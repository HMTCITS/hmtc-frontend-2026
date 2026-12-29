/**
 * HMTC CMS — Public CmsBlocks renderer component.
 *
 * Takes validated blocks array and renders them using approved block renderers.
 * Fully server-compatible and adheres to DESIGN.md constraints.
 */
import 'server-only';

import {
  BlockList,
  type BlockRenderContext,
} from '@/lib/directus/block-renderers';
import { type Block } from '@/lib/directus/blocks';

/** Same default as `directusAssetUrl`, which is client-only. */
const ASSET_BASE_URL = (
  process.env.NEXT_PUBLIC_DIRECTUS_ASSET_URL ||
  'https://directus.hmtc-its.com/assets'
).replace(/\/+$/, '');

type CmsBlocksProps = {
  blocks: Block[];
  /** Optional asset URL resolver. Defaults to using NEXT_PUBLIC_DIRECTUS_ASSET_URL or public endpoint. */
  assetUrlResolver?: (assetId: string) => string;
};

export default function CmsBlocks({
  blocks,
  assetUrlResolver,
}: CmsBlocksProps) {
  const resolveAssetUrl =
    assetUrlResolver ??
    ((assetId: string) => `${ASSET_BASE_URL}/${encodeURIComponent(assetId)}`);

  const context: BlockRenderContext = {
    resolveAssetUrl,
  };

  return <BlockList blocks={blocks} context={context} />;
}
