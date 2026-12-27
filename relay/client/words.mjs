// Small things both ends need: a code as somebody types it, the proof that one end knows it, and Claude's own link that fills in a connector.
export const typed = (code) => String(code ?? '').replace(/[\s-]/g, '').toUpperCase();
export async function hmac(key, value) {
  const text = new TextEncoder(), made = await globalThis.crypto.subtle.importKey('raw', text.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', made, text.encode(value))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
/** Opens Claude's form for a new connector, filled in; the person looks at it and agrees there. Documented at claude.com/docs/connectors/building/directory-vs-custom. */
export const addToClaude = (name, mcp) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(mcp)}`;
