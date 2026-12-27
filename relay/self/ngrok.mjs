// ngrok: an address of one's own that never changes, on its free plan too. The person makes the account and pastes its token on this computer's page;
// it goes nowhere but into this user's own settings file and to ngrok.
import ngrok from '@ngrok/ngrok';
import { Said } from './words.mjs';

export async function connectNgrok({ token, at, port }) {
  if (!/^[\w-]{20,200}$/.test(token ?? '')) throw new Said('這不像 ngrok 的 authtoken', 'This does not look like an ngrok authtoken');
  const open = (domain) => ngrok.forward({ addr: `127.0.0.1:${port}`, authtoken: token, ...(domain ? { domain } : {}) });
  let listener;
  try { listener = await open(at ? new URL(at).host : undefined); } catch (error) { throw plain(error); }
  return { url: listener.url(), close: () => listener.close().catch(() => {}) };
}

function plain(error) {
  const said = `${error?.message ?? ''} ${error?.errorCode ?? error?.error_code ?? ''}`;
  if (/ERR_NGROK_10[57]\b|authtoken|authentication failed/i.test(said)) return new Said('ngrok 不認得這個 authtoken，再複製一次', 'ngrok does not know this authtoken. Copy it again');
  if (/ERR_NGROK_334\b/.test(said)) return new Said('這個 ngrok 網址正在別的地方使用，先關掉那一個', 'This ngrok address is in use somewhere else. Stop that one first');
  const code = /ERR_NGROK_\d+/.exec(said)?.[0];
  return new Said(`連不上 ngrok${code ? `（${code}）` : ''}，看看網路`, `ngrok cannot be reached${code ? ` (${code})` : ''}. Check the network`);
}
