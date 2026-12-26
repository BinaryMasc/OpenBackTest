import { createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import { createSigner } from '../../../src/services/exchanges/signing';

it('signs with real Web Crypto in both encodings', async () => {
  const signer = await createSigner('secret');
  const expected = createHmac('sha256', 'secret').update('a=1&b=2');
  const digest = expected.digest();
  expect(await signer.hex('a=1&b=2')).toBe(digest.toString('hex'));
  expect(await signer.base64('a=1&b=2')).toBe(digest.toString('base64'));
});
