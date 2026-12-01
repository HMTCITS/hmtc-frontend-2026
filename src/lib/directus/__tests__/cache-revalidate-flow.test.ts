import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const runScriptPath = resolve(
  process.cwd(),
  'scripts/directus-schema/cms-revalidate-run-script.js',
);
const runScriptSource = readFileSync(runScriptPath, 'utf8');

function runScriptWithSecret(
  secret: string,
  trigger: { keys: (string | number)[] },
) {
  const source = runScriptSource.replace(
    "var SECRET = 'REPLACE_WITH_SHARED_RANDOM_SECRET';",
    `var SECRET = ${JSON.stringify(secret)};`,
  );
  const sandboxModule: {
    exports:
      | ((data: { $trigger: typeof trigger }) => {
          body: string;
          signature: string;
        })
      | null;
  } = { exports: null };

  runInNewContext(source, { module: sandboxModule });

  return sandboxModule.exports!({ $trigger: trigger });
}

describe('Directus cache revalidation Flow signer', () => {
  it('signs the exact compact body with HMAC-SHA256 in a bare JS sandbox', () => {
    const secret = 'local-test-secret';
    const keys = ['00000000-0000-4000-8000-000000000001'];
    const result = runScriptWithSecret(secret, { keys });
    const expectedBody = JSON.stringify({ collection: 'cms_pages', keys });
    const expectedSignature = createHmac('sha256', secret)
      .update(expectedBody, 'utf8')
      .digest('hex');

    expect(result).toEqual({
      body: expectedBody,
      signature: expectedSignature,
    });
  });

  it('hashes a secret longer than the 64-byte HMAC block before signing', () => {
    const secret = 'x'.repeat(100);
    const keys = ['00000000-0000-4000-8000-000000000001'];
    const result = runScriptWithSecret(secret, { keys });
    const expectedSignature = createHmac('sha256', secret)
      .update(result.body, 'utf8')
      .digest('hex');

    expect(result.signature).toBe(expectedSignature);
  });

  it('keeps integer keys as JSON numbers and signs that body', () => {
    const secret = 'local-test-secret';
    const keys = [1, 42];
    const result = runScriptWithSecret(secret, { keys });
    const expectedBody = '{"collection":"cms_pages","keys":[1,42]}';
    const expectedSignature = createHmac('sha256', secret)
      .update(expectedBody, 'utf8')
      .digest('hex');

    expect(result).toEqual({
      body: expectedBody,
      signature: expectedSignature,
    });
  });

  it('accepts exactly 100 keys', () => {
    const keys = Array.from({ length: 100 }, (_, index) => index + 1);
    const result = runScriptWithSecret('local-test-secret', { keys });

    expect(JSON.parse(result.body)).toEqual({ collection: 'cms_pages', keys });
  });

  it('rejects more than 100 keys', () => {
    const keys = Array.from({ length: 101 }, (_, index) => index + 1);

    expect(() => runScriptWithSecret('local-test-secret', { keys })).toThrow(
      'Expected 1–100 UUID or integer keys in $trigger.keys',
    );
  });

  it('rejects an empty key list before sending an invalid webhook', () => {
    expect(() =>
      runScriptWithSecret('local-test-secret', { keys: [] }),
    ).toThrow('Expected 1–100 UUID or integer keys in $trigger.keys');
  });
});
