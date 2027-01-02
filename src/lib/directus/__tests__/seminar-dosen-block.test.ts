import {
  blockDefaults,
  parseBlocksForRead,
  parseBlocksForWrite,
} from '../blocks';

describe('Seminar Dosen CMS block', () => {
  it('accepts a complete, typed seminar payload for publication', () => {
    const block = blockDefaults.seminarDosen();
    block.props.content.heroImage.asset =
      '11111111-1111-4111-8111-111111111111';
    block.props.content.speaker.image.asset =
      '22222222-2222-4222-8222-222222222222';

    expect(parseBlocksForWrite([block], 'publish')).toEqual([block]);
  });

  it('rejects image paths where a Directus asset UUID is required', () => {
    const block = blockDefaults.seminarDosen();
    block.props.content.heroImage.asset = '/images/seminar.png';

    expect(() => parseBlocksForWrite([block], 'publish')).toThrow();
  });

  it('counts the bespoke block as the single page heading on read', () => {
    const block = blockDefaults.seminarDosen();

    expect(parseBlocksForRead([block]).invalid).toEqual([]);
  });

  it('accepts an allowlisted registration apiEndpoint', () => {
    const block = blockDefaults.seminarDosen();
    block.props.content.registration.apiEndpoint = '/api/seminar-dosen-2';

    expect(parseBlocksForWrite([block], 'publish')).toEqual([block]);
  });

  it('rejects a registration apiEndpoint outside the allowlist', () => {
    const block = blockDefaults.seminarDosen();
    (block.props.content.registration as { apiEndpoint?: string }).apiEndpoint =
      '/api/other';

    expect(() => parseBlocksForWrite([block], 'publish')).toThrow();
  });
});
