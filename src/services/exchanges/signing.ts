export interface RequestSigner {
  hex: (message: string) => Promise<string>;
  base64: (message: string) => Promise<string>;
}

/** HMAC-SHA256 signer. The secret becomes a non-extractable key and is not kept. */
export async function createSigner(secret: string): Promise<RequestSigner> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Signing requests needs HTTPS or localhost.');
  const encoder = new TextEncoder();
  const key = await subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sign = async (message: string) => new Uint8Array(await subtle.sign('HMAC', key, encoder.encode(message)));
  return {
    hex: async message => Array.from(await sign(message), byte => byte.toString(16).padStart(2, '0')).join(''),
    base64: async message => btoa(String.fromCharCode(...await sign(message))),
  };
}
