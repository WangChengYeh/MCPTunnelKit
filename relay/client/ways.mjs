// The three ways an AI may reach the app, as one: the person picks, and only the picked one is ever on.
//   cloudflare  the developer's relay      createRelayClient, enrol()
//   own         one's own relay            createRelayClient, pair()
//   openai      OpenAI's Secure MCP Tunnel createOpenAIWay, native code holds the key (javascript/mcp-tunnel.mjs)
// Each way: { state(), on(), off(), … }. What it can do stands in WAYS, so the app draws only the buttons that are there.

export const WAYS = Object.freeze({
  cloudflare: { code: true, letGo: true, ais: ['Claude', 'ChatGPT', 'Codex', 'Claude Code', 'Gemini CLI', 'VS Code', 'Cursor'] },
  own: { code: true, letGo: true, ais: ['Claude', 'ChatGPT', 'Codex', 'Claude Code', 'Gemini CLI', 'VS Code', 'Cursor'] },
  openai: { code: false, letGo: false, ais: ['ChatGPT', 'Codex'] }, // who may use it is set at OpenAI, not here
});

/** make: { cloudflare(), own(), openai() } → that way, made when it is first picked. picked: what keep() was last given, or null. */
export function createWays({ make, picked = null, keep = () => {}, onState = () => {} }) {
  const made = new Map(); let now = Object.hasOwn(WAYS, picked ?? '') ? picked : null, turn = Promise.resolve();
  const way = (name) => { if (!Object.hasOwn(WAYS, name) || !make[name]) throw new Error('no-such-way'); if (!made.has(name)) made.set(name, make[name]()); return made.get(name); };
  const state = () => ({ way: now, can: now && WAYS[now], ...(now ? way(now).state() : { on: false, up: false }) });
  const say = () => { try { onState(state()); } catch { /* the app's own */ } };
  const next = (work) => (turn = turn.catch(() => {}).then(work)); // a second press waits for the first
  return Object.freeze({
    state, get way() { return now && way(now); },
    /** The one before is off, and has said so, before another is picked. Picking turns nothing on. */
    pick: (name) => next(async () => { if (name === now) return state(); way(name); if (now) await way(now).off(); now = name; await keep(name); say(); return state(); }),
    on: () => next(async () => { if (!now) throw new Error('none-picked'); try { return await way(now).on(); } finally { say(); } }),
    off: () => next(async () => { if (now) await way(now).off(); say(); return state(); }),
  });
}

const WHY = { local_mcp_connect_failed: 'app', local_mcp_discovery_failed: 'app', local_mcp_disconnected: 'app', mcp_bridge_start_failed: 'app', mcp_bridge_disconnected: 'app',
  tunnel_configuration_failed: 'settings', tunnel_start_failed: 'offline', tunnel_ended: 'offline', tunnel_first_poll_timeout: 'refused-or-offline', cleanup_failed: 'restart-app' };
/** OpenAI's tunnel in the shape of the others. kit: createMCPTunnelKit(). profile: the name native code keeps the tunnel's id and key under; the key
 *  itself never comes here. The same rules hold as for a relay: the person has it on now, and the app is in front. */
export function createOpenAIWay({ kit, profile, authorized, onState = () => {}, documentImpl = globalThis.document, every = 500, wait = 40000, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (id) => clearTimeout(id), steady = () => performance.now() }) {
  let on = false, up = false, problem = null, watch = null, run = 0;
  const inFront = () => !documentImpl || documentImpl.visibilityState !== 'hidden', agreed = () => { try { return authorized() === true; } catch { return false; } };
  const state = () => ({ on, up, problem, ais: [...WAYS.openai.ais], paired: Boolean(profile) });
  const changed = () => { try { onState(state()); } catch { /* the app's own */ } };
  const set = (is, why = null) => { if (up !== is || problem !== why) { up = is; problem = why; changed(); } };
  /** Off, and it is really off: only then may another start. */
  async function stopped() { clearTimer(watch); await kit.stop(); for (const end = steady() + 15000; ;) { const { phase } = await kit.status(); if (phase !== 'stopping' && phase !== 'starting' && phase !== 'ready') return phase; if (steady() > end) return 'cleanup_failed'; await new Promise((r) => setTimer(r, every / 5)); } }
  async function off() { on = false; run++; documentImpl?.removeEventListener('visibilitychange', front); const phase = await stopped(); set(false, phase === 'cleanup_failed' ? 'restart-app' : null); changed(); return state(); }
  async function begin(mine) {
    if (await stopped() === 'cleanup_failed') { set(false, 'restart-app'); throw new Error('restart-app'); }
    if (mine !== run) return;
    await kit.start(profile);
    for (const end = steady() + wait; mine === run;) {
      const { phase, errorCode } = await kit.status();
      if (mine !== run) return;
      if (phase === 'ready') { set(true); look(mine); return; }
      if (phase === 'failed' || phase === 'cleanup_failed' || steady() > end) { const why = WHY[errorCode ?? phase] ?? 'refused-or-offline'; set(false, why); if (steady() > end) await kit.stop(); throw new Error(why); }
      await new Promise((r) => setTimer(r, every));
    }
  }
  /** It says nothing by itself when it ends, so it is asked. */
  function look(mine) {
    watch = setTimer(async () => {
      if (mine !== run) return;
      if (!agreed()) return void off();
      const { phase, errorCode } = await kit.status().catch(() => ({ phase: 'failed' }));
      if (mine !== run) return;
      if (phase === 'ready') return look(mine);
      set(false, WHY[errorCode] ?? 'offline');
      if (on && inFront()) watch = setTimer(() => { if (mine === run && on && agreed()) begin(mine).catch(() => look(mine)); }, every * 10);
    }, every * 10);
  }
  function front() { const mine = ++run; if (!inFront()) stopped().then(() => { if (mine === run) set(false); }); else if (on && agreed()) begin(mine).catch(() => { if (mine === run) look(mine); }); }
  return Object.freeze({ state, off, async on() { if (!profile) throw new Error('not-paired'); if (!agreed()) throw new Error('off'); if (on && up) return state(); on = true; const mine = ++run; documentImpl?.addEventListener('visibilitychange', front); changed(); await begin(mine); return state(); } });
}
