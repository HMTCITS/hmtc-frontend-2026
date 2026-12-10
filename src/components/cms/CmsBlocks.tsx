/**
 * HMTC CMS — Public CmsBlocks renderer component.
 *
 * Takes validated blocks array and renders them using approved block renderers.
 * Fully server-compatible and adheres to DESIGN.md constraints.
 */
import 'server-only';

import { BLOCK_RENDERERS, type BlockRenderContext } from '@/lib/directus/block-renderers';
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

  return (
    <div className='flex flex-col w-full'>
      {blocks.map((block) => {
        const Renderer = BLOCK_RENDERERS[block.type] as (props: {
          block: any;
          context: BlockRenderContext;
        }) => React.ReactNode;

        if (!Renderer) {
          return (
            <div key={block.id} className='p-4 my-2 border border-red-200 bg-red-50 text-red-700 rounded-lg'>
              <p className='text-sm font-semibold'>Peringatan CMS: Tipe blok &quot;{block.type}&quot; tidak dikenal.</p>
            </div>
          );
        }

        return (
          <div key={block.id} className='w-full'>
            <Renderer block={block} context={context} />
          </div>
        );
      })}
    </div>
  );
}
