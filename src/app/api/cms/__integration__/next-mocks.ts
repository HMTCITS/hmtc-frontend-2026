/**
 * Stand-ins for the parts of Next.js that need a running server. Kept free of
 * app imports: `jest.mock` factories require this module while the app
 * modules that import `next/headers` are still loading.
 *
 *   jest.mock('next/headers', () =>
 *     jest
 *       .requireActual<typeof import('./next-mocks')>('./next-mocks')
 *       .nextHeadersMock(),
 *   );
 */

const jar = { active: new Map<string, string>() };

/** Make `cookies()` read and write this map until the next swap. */
export function setActiveCookieJar(cookies: Map<string, string>): void {
  jar.active = cookies;
}

export function nextHeadersMock() {
  return {
    cookies: async () => ({
      get: (name: string) =>
        jar.active.has(name)
          ? { name, value: jar.active.get(name) as string }
          : undefined,
      set: (name: string, value: string, options: { maxAge?: number } = {}) => {
        if (options.maxAge === 0) jar.active.delete(name);
        else jar.active.set(name, value);
      },
    }),
  };
}

export function nextCacheMock() {
  return { revalidateTag: jest.fn() };
}
