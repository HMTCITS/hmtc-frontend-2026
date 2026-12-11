import fs from 'node:fs';
import path from 'node:path';

import { publishBlocksSchema } from '@/lib/directus/blocks';

const SQL_PATH = 'directus/seed/50-seminar-dosen-2026.sql';
const sql = fs.readFileSync(path.join(process.cwd(), SQL_PATH), 'utf8');

function seededBlocks(): unknown {
  const match =
    /INSERT INTO seminar_dosen_2026_blocks[\s\S]*?\$json\$([\s\S]*?)\$json\$::json/.exec(
      sql,
    );
  if (!match) throw new Error('Seminar Dosen seed blocks are missing');
  return JSON.parse(match[1]);
}

describe('local Seminar Dosen 2026 seed', () => {
  it('contains publish-valid blocks for the Seminar Dosen-specific renderer', () => {
    const blocks = publishBlocksSchema.parse(seededBlocks());
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('seminarDosen');
  });

  it('includes the uploaded Directus assets and stays local-only/idempotent', () => {
    expect(sql).toMatch(/Local Directus only/);
    expect(sql).toMatch(/ON CONFLICT \(id\) DO NOTHING/);

    for (const filename of [
      'seminar-dosen-hero.png',
      'seminar-dosen-speaker.png',
    ]) {
      expect(
        fs.existsSync(
          path.join(process.cwd(), 'directus/seed/assets', filename),
        ),
      ).toBe(true);
    }
  });
});
