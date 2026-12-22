/**
 * HMTC CMS — Public CmsBlocks renderer component.
 *
 * Takes validated blocks array and renders them using approved block renderers.
 * Fully server-compatible and adheres to DESIGN.md constraints.
 */
import 'server-only';

import { BlockList, type BlockRenderContext } from '@/lib/directus/block-renderers';
import { type Block } from '@/lib/directus/blocks';

type CmsBlocksProps = {
  blocks: Block[];
  /** Optional asset URL resolver. Defaults to using NEXT_PUBLIC_DIRECTUS_ASSET_URL or public endpoint. */
  assetUrlResolver?: (assetId: string) => string;
};

export default function CmsBlocks({ blocks, assetUrlResolver }: CmsBlocksProps) {
  const resolveAssetUrl =
    assetUrlResolver ??
    ((assetId: string) => {
      const baseUrl = process.env.NEXT_PUBLIC_DIRECTUS_ASSET_URL || 'https://directus.hmtc-its.com/assets';
      return `${baseUrl}/${assetId}`;
    });

  const context: BlockRenderContext = {
    resolveAssetUrl,
  };

  return <BlockList blocks={blocks} context={context} />;
}
