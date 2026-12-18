'use client';

import { ImageIcon, ImageOff } from 'lucide-react';
import { useState } from 'react';

import Typography from '@/components/Typography';
import { cn } from '@/lib/utils';

import { useAssetUrl } from './asset-url';

/**
 * Thumbnail of one asset, or an empty frame when there is none.
 *
 * A plain `<img>`, like the block renderers: in development the URL points at a
 * local Directus, which `images.remotePatterns` does not allow, and an editor
 * thumbnail gains nothing from Next.js image optimisation. A URL that does not
 * load (deleted file, id that is not an asset) shows a fallback with the id.
 */
export function AssetPreview({
  assetId,
  alt,
  className,
}: {
  assetId: string | undefined;
  alt: string;
  className?: string;
}) {
  const resolveAssetUrl = useAssetUrl();
  const [failedId, setFailedId] = useState<string | null>(null);

  const frame = cn(
    'flex aspect-video w-full max-w-xs items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-muted-foreground',
    className,
  );

  if (!assetId) {
    return (
      <div className={cn(frame, 'flex-col gap-1 border-dashed')}>
        <ImageIcon aria-hidden='true' className='size-5' />
        <Typography as='p' font='satoshi' variant='c2'>
          Belum ada gambar
        </Typography>
      </div>
    );
  }

  if (failedId === assetId) {
    return (
      <div className={cn(frame, 'flex-col gap-1 px-3 text-center')}>
        <ImageOff aria-hidden='true' className='size-5' />
        <Typography as='p' font='satoshi' variant='c2'>
          Pratinjau tidak tersedia
        </Typography>
        <Typography
          as='p'
          font='jetbrainsMono'
          variant='c0'
          className='max-w-full truncate'
        >
          {assetId}
        </Typography>
      </div>
    );
  }

  return (
    <div className={frame}>
      {/* eslint-disable-next-line @next/next/no-img-element -- see the component comment */}
      <img
        src={resolveAssetUrl(assetId)}
        alt={alt}
        loading='lazy'
        decoding='async'
        onError={() => setFailedId(assetId)}
        className='size-full object-contain'
      />
    </div>
  );
}
