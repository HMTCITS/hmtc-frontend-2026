/**
 * HMTC CMS — Public CmsBlocks renderer component.
 *
 * Takes validated blocks array and renders them using approved block renderers,
 * inside the site navbar and footer. The chrome lives here, not in a block, so
 * every CMS page has it exactly once whatever blocks it is made of.
 * Fully server-compatible and adheres to DESIGN.md constraints.
 */
import 'server-only';

import Footer from '@/layouts/Footer';
import NavbarLanding from '@/layouts/NavbarLanding';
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

  return (
    <>
      <NavbarLanding isActive />
      <main className='min-h-screen bg-white'>
        <BlockList blocks={blocks} context={context} />
      </main>
      <Footer />
    </>
  );
}
