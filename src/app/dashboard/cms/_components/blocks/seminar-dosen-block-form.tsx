'use client';

import { useEffect, useState } from 'react';

import { FieldSet } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { BLOCK_META, seminarDosenBlock } from '@/lib/directus/blocks';

import type { BlockFormProps } from './block-form-utils';

export function SeminarDosenBlockForm({
  value,
  onChange: onChangeAction,
  disabled,
}: BlockFormProps<'seminarDosen'>) {
  const [json, setJson] = useState(() =>
    JSON.stringify(value.props.content, null, 2),
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setJson(JSON.stringify(value.props.content, null, 2));
  }, [value]);

  function update(next: string) {
    setJson(next);
    try {
      const content: unknown = JSON.parse(next);
      const result =
        seminarDosenBlock.shape.props.shape.content.safeParse(content);
      if (!result.success) {
        setError(result.error.issues[0]?.message ?? 'Konten tidak valid.');
        return;
      }
      setError(null);
      onChangeAction({ ...value, props: { content: result.data } });
    } catch {
      setError('JSON tidak valid.');
    }
  }

  return (
    <FieldSet
      disabled={disabled}
      aria-label={`Pengaturan blok ${BLOCK_META.seminarDosen.label}`}
      className='gap-3'
    >
      <label
        htmlFor={`seminar-dosen-${value.id}`}
        className='text-sm font-medium'
      >
        Konten Seminar Dosen (JSON)
      </label>
      <Textarea
        id={`seminar-dosen-${value.id}`}
        value={json}
        onChange={(event) => update(event.currentTarget.value)}
        rows={24}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `seminar-dosen-error-${value.id}` : undefined}
        className='font-mono text-xs'
      />
      {error ? (
        <p
          id={`seminar-dosen-error-${value.id}`}
          role='alert'
          className='text-sm text-destructive'
        >
          {error}
        </p>
      ) : null}
      <p className='text-sm text-muted-foreground'>
        Gunakan UUID aset Directus untuk gambar. Endpoint pendaftaran hanya
        boleh salah satu dari /api/seminar-dosen, /api/seminar-dosen-2,
        /api/seminar-dosen-3, atau /api/seminar-dosen-4 (default:
        /api/seminar-dosen).
      </p>
    </FieldSet>
  );
}
