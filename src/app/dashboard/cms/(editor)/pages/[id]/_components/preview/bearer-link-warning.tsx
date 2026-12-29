import Typography from '@/components/Typography';

/**
 * The C5 disclosure: possession of a preview link grants access. Shown before a
 * link is created and again next to the URL.
 */
export function BearerLinkWarning() {
  return (
    <div
      role='note'
      className='space-y-0.5 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2'
    >
      <Typography
        as='p'
        font='satoshi'
        weight='medium'
        variant='s3'
        className='text-destructive'
      >
        Ini bearer link
      </Typography>
      <Typography
        as='p'
        font='satoshi'
        variant='b4'
        className='text-foreground'
      >
        Siapa pun yang memegang link ini bisa melihat pratinjau tanpa login,
        sampai link kedaluwarsa atau dicabut. Bagikan hanya ke orang yang perlu,
        dan cabut link yang tidak dipakai lagi.
      </Typography>
    </div>
  );
}
