// Two small things both ends need: a code as somebody types it, and the proof that one end knows it.
export const typed = (code) => String(code ?? '').replace(/[\s-]/g, '').toUpperCase();
export async function hmac(key, value) {
  const text = new TextEncoder(), made = await globalThis.crypto.subtle.importKey('raw', text.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', made, text.encode(value))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
