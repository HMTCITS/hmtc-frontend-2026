'use client';

import { ArrowRight, CalendarDays, FilePlus2, Layers3, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';

import Typography from '@/components/Typography';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useCmsProkers } from '@/hooks/api/cms/useCmsProkers';
import { useCreatePage } from '@/hooks/api/cms/useCreatePage';
import { CmsClientError } from '@/lib/cms-client';

const PAGE_TYPES = [
  {
    value: 'event',
    label: 'Event',
    description: 'Acara dengan jadwal, lokasi, atau pendaftaran.',
    Icon: CalendarDays,
  },
  {
    value: 'program',
    label: 'Program',
    description: 'Program kerja atau layanan yang berjalan.',
    Icon: Layers3,
  },
] as const;

export function CreatePage() {
  const router = useRouter();
  const prokersQuery = useCmsProkers();
  const createPage = useCreatePage();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [prokerId, setProkerId] = useState('');
  const [pageType, setPageType] = useState<'event' | 'program'>('event');
  const [editionYear, setEditionYear] = useState(new Date().getFullYear());

  const prokers = prokersQuery.data?.items ?? [];
  const selectedProkerId = prokerId || prokers[0]?.id || '';
  const error = createPage.error;
  const message =
    error instanceof CmsClientError
      ? error.message
      : error instanceof Error
        ? error.message
        : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProkerId) return;

    try {
      const result = await createPage.mutateAsync({
        prokerId: selectedProkerId,
        editionYear,
        title,
        pageType,
      });
      router.push(`/dashboard/cms/pages/${result.page.id}`);
    } catch {
      // The mutation error is shown beside the form fields.
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type='button' size='sm'>
          <FilePlus2 aria-hidden='true' />
          Halaman baru
        </Button>
      </DialogTrigger>

      <DialogContent className='max-h-[90vh] overflow-y-auto p-0'>
        <DialogTitle className='sr-only'>Buat halaman baru</DialogTitle>
        <DialogDescription className='sr-only'>
          Isi informasi dasar untuk membuat draft halaman CMS.
        </DialogDescription>
        <form
          id='create-cms-page-form'
          onSubmit={submit}
          className='overflow-hidden rounded-lg'
        >
          <DialogHeader className='flex-row items-start justify-between gap-4 border-b border-border bg-muted/40 p-5 text-left sm:p-6'>
            <div className='flex items-start gap-3'>
              <span className='flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary'>
                <FilePlus2 aria-hidden='true' className='size-5' />
              </span>
              <div className='space-y-1'>
                <Typography
                  as='h2'
                  font='satoshi'
                  weight='semibold'
                  variant='s2'
                  className='text-foreground'
                >
                  Buat halaman baru
                </Typography>
                <Typography
                  as='p'
                  font='satoshi'
                  variant='b4'
                  className='text-muted-foreground'
                >
                  Draft akan dibuat untuk satu proker dan tahun edisi.
                </Typography>
              </div>
            </div>
            <Button
              type='button'
              variant='ghost'
              size='icon'
              aria-label='Tutup form'
              onClick={() => setOpen(false)}
            >
              <X aria-hidden='true' />
            </Button>
            <Typography
              as='span'
              font='satoshi'
              weight='medium'
              variant='c2'
              className='rounded-full border border-border bg-background px-2.5 py-1 text-muted-foreground'
            >
              DRAFT
            </Typography>
          </DialogHeader>

          <div className='space-y-5 p-5 sm:p-6'>
            {prokersQuery.isPending ? (
              <div
                role='status'
                className='rounded-md border border-border bg-muted/30 p-4'
              >
                <Typography
                  as='p'
                  font='satoshi'
                  variant='b4'
                  className='text-muted-foreground'
                >
                  Memuat daftar proker…
                </Typography>
              </div>
            ) : prokersQuery.error ? (
              <div
                role='alert'
                className='rounded-md border border-destructive/30 bg-destructive/5 p-4'
              >
                <Typography
                  as='p'
                  font='satoshi'
                  variant='b4'
                  className='text-destructive'
                >
                  Gagal memuat proker. Muat ulang halaman dan coba lagi.
                </Typography>
              </div>
            ) : prokers.length === 0 ? (
              <div className='rounded-md border border-dashed border-border p-5 text-center'>
                <Typography
                  as='p'
                  font='satoshi'
                  variant='b4'
                  className='text-muted-foreground'
                >
                  Tidak ada proker yang dapat dipilih untuk akun ini.
                </Typography>
              </div>
            ) : (
              <>
                <div className='grid gap-5 sm:grid-cols-2'>
                  <label className='space-y-2 sm:col-span-2'>
                    <Typography
                      as='span'
                      font='satoshi'
                      weight='medium'
                      variant='b4'
                      className='text-foreground'
                    >
                      Proker
                    </Typography>
                    <select
                      className='h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
                      value={selectedProkerId}
                      onChange={(event) => setProkerId(event.target.value)}
                      required
                    >
                      {prokers.map((proker) => (
                        <option key={proker.id} value={proker.id}>
                          {proker.title} · {proker.slug}
                        </option>
                      ))}
                    </select>
                  </label>

                  <fieldset className='space-y-2 sm:col-span-2'>
                    <legend>
                      <Typography
                        as='span'
                        font='satoshi'
                        weight='medium'
                        variant='b4'
                        className='text-foreground'
                      >
                        Jenis halaman
                      </Typography>
                    </legend>
                    <div className='grid gap-3 sm:grid-cols-2'>
                      {PAGE_TYPES.map(({ value, label, description, Icon }) => {
                        const selected = pageType === value;
                        return (
                          <button
                            key={value}
                            type='button'
                            aria-pressed={selected}
                            className={`flex min-h-24 items-start gap-3 rounded-md border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${selected ? 'border-primary bg-accent/60' : 'border-border bg-background hover:bg-muted/50'}`}
                            onClick={() => setPageType(value)}
                          >
                            <span
                              className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md ${selected ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}
                            >
                              <Icon aria-hidden='true' className='size-4' />
                            </span>
                            <span className='space-y-1'>
                              <Typography
                                as='span'
                                font='satoshi'
                                weight='medium'
                                variant='b4'
                                className='block text-foreground'
                              >
                                {label}
                              </Typography>
                              <Typography
                                as='span'
                                font='satoshi'
                                variant='c1'
                                className='block text-muted-foreground'
                              >
                                {description}
                              </Typography>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <label className='space-y-2 sm:col-span-2'>
                    <Typography
                      as='span'
                      font='satoshi'
                      weight='medium'
                      variant='b4'
                      className='text-foreground'
                    >
                      Judul halaman
                    </Typography>
                    <Input
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      maxLength={255}
                      required
                      placeholder='Contoh: Bluecamp 2026'
                      className='h-10 bg-background shadow-sm'
                    />
                    <Typography
                      as='span'
                      font='satoshi'
                      variant='c1'
                      className='block text-muted-foreground'
                    >
                      Judul dapat disesuaikan lagi di editor.
                    </Typography>
                  </label>

                  <label className='space-y-2 sm:max-w-xs'>
                    <Typography
                      as='span'
                      font='satoshi'
                      weight='medium'
                      variant='b4'
                      className='text-foreground'
                    >
                      Tahun edisi
                    </Typography>
                    <Input
                      type='number'
                      min={2000}
                      max={2100}
                      value={editionYear}
                      onChange={(event) =>
                        setEditionYear(Number(event.target.value))
                      }
                      required
                      className='h-10 bg-background shadow-sm'
                    />
                  </label>
                </div>

                {message ? (
                  <div
                    role='alert'
                    className='rounded-md border border-destructive/30 bg-destructive/5 p-3'
                  >
                    <Typography
                      as='p'
                      font='satoshi'
                      variant='b4'
                      className='text-destructive'
                    >
                      {message}
                    </Typography>
                  </div>
                ) : null}

                <div className='flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4'>
                  <Typography
                    as='p'
                    font='satoshi'
                    variant='c1'
                    className='text-muted-foreground'
                  >
                    Halaman dibuat sebagai draft dan belum dipublikasikan.
                  </Typography>
                  <Button
                    type='submit'
                    disabled={!selectedProkerId || createPage.isPending}
                  >
                    {createPage.isPending
                      ? 'Membuat draft…'
                      : 'Buat dan buka editor'}
                    {!createPage.isPending ? (
                      <ArrowRight aria-hidden='true' />
                    ) : null}
                  </Button>
                </div>
              </>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
