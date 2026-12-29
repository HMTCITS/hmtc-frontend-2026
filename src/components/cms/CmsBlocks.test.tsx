import '@testing-library/jest-dom';

import { render, screen } from '@testing-library/react';

import { type Block, createBlock } from '@/lib/directus/blocks';

import CmsBlocks from './CmsBlocks';

// The ESM build of lucide-react is not transformed by Jest.
jest.mock(
  'lucide-react',
  () =>
    new Proxy(
      {},
      {
        get: (_, exportName) =>
          exportName === '__esModule' ? false : () => null,
      },
    ),
);
// WebGL backgrounds, which jsdom cannot run.
jest.mock('../PixelBlast', () => ({ __esModule: true, default: () => null }));
jest.mock('../seminar/SeminarRegistrationForm', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('server-only', () => ({}));
jest.mock('../../layouts/NavbarLanding', () => ({
  __esModule: true,
  default: () => <header>Navbar</header>,
}));
jest.mock('../../layouts/Footer', () => ({
  __esModule: true,
  default: () => <footer>Footer</footer>,
}));

const richText: Block = {
  ...(createBlock('richText') as Extract<Block, { type: 'richText' }>),
  props: { heading: 'Tentang', paragraphs: ['Isi'] },
};

describe('CmsBlocks', () => {
  it.each(['hero', 'seminarDosen'] as const)(
    'puts a page opened by a %s block in the site navbar and footer, once',
    (type) => {
      render(<CmsBlocks blocks={[createBlock(type), richText]} />);

      const main = screen.getByRole('main');
      const footer = screen.getByRole('contentinfo');
      const banner = screen.getByRole('banner');
      expect(main).toContainElement(
        screen.getByRole('heading', { name: 'Tentang' }),
      );
      expect(main).not.toContainElement(footer);
      expect(main).not.toContainElement(banner);
      // Every block sits between the navbar and the footer.
      expect(banner.nextElementSibling).toBe(main);
      expect(main.nextElementSibling).toBe(footer);
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    },
  );
});
