'use client';

import { FieldSet } from '@/components/ui/field';
import type { AssetDto } from '@/lib/cms/dto';
import {
  BLOCK_LIMITS,
  BLOCK_META,
  type BlockOf,
  galleryBlock,
} from '@/lib/directus/blocks';

import { AssetPicker, AssetUploadButton } from '../assets';
import { ChoiceField, TextField } from './block-fields';
import {
  type BlockFormProps,
  optionalText,
  withProps,
} from './block-form-utils';
import { ItemListEditor } from './item-list-editor';
import { useBlockForm } from './use-block-form';

type GalleryProps = BlockOf<'gallery'>['props'];
type GalleryImage = GalleryProps['images'][number];

const LAYOUT_LABELS: Record<GalleryProps['layout'], string> = {
  grid: 'Grid',
  masonry: 'Masonry',
};

export function GalleryBlockForm({
  value,
  onChange,
  disabled,
}: BlockFormProps<'gallery'>) {
  const form = useBlockForm(galleryBlock, value);
  const { props } = value;

  const set = (patch: Partial<GalleryProps>) =>
    onChange(withProps(value, patch));

  const setImage = (index: number, patch: Partial<GalleryImage>) =>
    set({
      images: props.images.map((image, position) => {
        if (position !== index) return image;
        const next: Record<string, unknown> = { ...image, ...patch };
        // An emptied optional field is removed, never stored as `''`.
        if (next.caption === undefined) delete next.caption;
        return next as GalleryImage;
      }),
    });

  // Each uploaded file becomes a row. The alt text is prefilled so the row is
  // valid until the editor describes the photo, as before.
  const addImages = (assets: AssetDto[]) =>
    set({
      images: [
        ...props.images,
        ...assets.map(
          (asset): GalleryImage => ({ asset: asset.id, alt: 'Gambar baru' }),
        ),
      ].slice(0, BLOCK_LIMITS.galleryImages),
    });

  return (
    <FieldSet
      disabled={disabled}
      aria-label={`Pengaturan blok ${BLOCK_META.gallery.label}`}
      className='gap-5'
    >
      <TextField
        label='Judul bagian'
        value={props.heading ?? ''}
        onValueChange={(text) => set({ heading: optionalText(text) })}
        {...form.field('props.heading')}
      />
      <ChoiceField
        label='Tata letak'
        value={props.layout}
        options={LAYOUT_LABELS}
        onValueChange={(layout) => set({ layout })}
      />

      <ItemListEditor
        label='Gambar'
        description='Pilih satu atau beberapa file sekaligus. JPEG, PNG, WebP, atau AVIF, maksimal 10 MB per file.'
        items={props.images}
        onChange={(images) => set({ images })}
        addControl={
          <AssetUploadButton
            label='Tambah gambar'
            remaining={BLOCK_LIMITS.galleryImages - props.images.length}
            onUploaded={addImages}
          />
        }
        itemAriaLabel={(_, index) => `gambar ${index + 1}`}
        max={BLOCK_LIMITS.galleryImages}
        error={form.errorAt('props.images')}
        addLabel='Tambah gambar'
        emptyLabel='Belum ada gambar. Halaman tidak bisa dipublikasikan selama blok ini kosong.'
        renderFields={(image, index) => (
          <>
            <AssetPicker
              label='Aset'
              itemName={`gambar ${index + 1}`}
              value={image.asset}
              uploadTitle={image.alt}
              onValueChange={(asset) => {
                // A gallery image is required; it is replaced, never cleared.
                if (asset) setImage(index, { asset });
              }}
              {...form.field(`props.images.${index}.asset`)}
            />
            <TextField
              label='Teks alternatif'
              hint='Menjelaskan gambar untuk pembaca layar.'
              value={image.alt}
              onValueChange={(alt) => setImage(index, { alt })}
              {...form.field(`props.images.${index}.alt`)}
            />
            <TextField
              label='Keterangan'
              value={image.caption ?? ''}
              onValueChange={(text) =>
                setImage(index, { caption: optionalText(text) })
              }
              {...form.field(`props.images.${index}.caption`)}
            />
          </>
        )}
      />
    </FieldSet>
  );
}
