// The page on this computer. It listens at 127.0.0.1 only, on a port of its own that the tunnel never forwards, and answers nobody without the secret in
// the address it was opened with: another program's page, or a web site that points its name here, learns nothing and can change nothing.
import http from 'node:http';
import qrcode from 'qrcode-generator';
import { addToClaude, english, secret } from '../core.mjs';
import licenses from './licenses.mjs';
import { LIVE, PAGE, wordsOf } from './words.mjs';

export async function createPage({ product, port, relayPort, now, kept, connect, shown, quit, remove }) {
  const pass = secret(24); let origin = '', reach = null;
  const state = (say) => {
    const relay = now.relay, made = relay?.pairing.open(), at = relay?.home.origin;
    return { title: product.title, app: product.app.name, way: kept.way?.kind ?? null, at: at ?? kept.way?.at ?? null, mcp: at ? `${at}/mcp` : null, claude: at ? addToClaude(product.app.name, `${at}/mcp`) : null, on: Boolean(relay), wrong: now.wrong?.[say] ?? null, reach,
      code: made ? { shown: shown(made.code), left: Math.round((made.until - Date.now()) / 1000), whole: `${at} ${shown(made.code)}`, qr: picture(`${at} ${shown(made.code)}`) } : null, devices: relay?.list() ?? [] };
  };
  const wishes = {
    async ngrok({ token }) { await connect({ kind: 'ngrok', token: String(token ?? '').trim() }); },
    async own({ at }) { await connect({ kind: 'own', at }); },
    pair() { now.relay?.pairing.start(); },
    unpair() { now.relay?.pairing.stop(); },
    async forget({ id }) { if (now.relay?.list().some((d) => d.id === id)) await now.relay.device(id).forget(); },
    async drop({ id, ai }) { const relay = now.relay; if (relay?.list().some((d) => d.id === id)) await relay.device(id).drop(ai); },
    async look() { // the way round, as an AI would come
      const at = now.relay?.home.origin; if (!at) return;
      try { reach = (await fetch(`${at}/healthz`, { redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'ngrok-skip-browser-warning': '1' } })).ok; } catch { reach = false; }
    },
    quit() { setTimeout(() => quit().finally(() => process.exit(0)), 300); }, // a newer one takes its place
    remove() { setTimeout(() => remove().finally(() => process.exit(0)), 300); },
  };
  const server = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }); res.end(body); };
    const say = english(req.headers['accept-language']) ? 'en' : 'zh';
    if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) return send(403, '{}');
    if (req.method === 'GET' && req.url === '/') return send(200, HTML(product, relayPort, PAGE[say]), 'text/html; charset=utf-8');
    if (req.method === 'GET' && req.url === '/page.js') return send(200, SCRIPT(LIVE[say]), 'text/javascript; charset=utf-8');
    if (req.method === 'GET' && req.url === '/licenses') return send(200, licenses, 'text/plain; charset=utf-8');
    if (req.headers['x-pass'] !== pass) return send(403, '{}');
    if (req.method === 'GET' && req.url === '/state') return send(200, JSON.stringify(state(say)));
    if (req.method !== 'POST' || req.url !== '/do') return send(404, '{}');
    let body = ''; for await (const part of req) { body += part; if (body.length > 4096) return req.destroy(); }
    try { const wish = JSON.parse(body); if (!Object.hasOwn(wishes, wish.do)) return send(400, '{}'); await wishes[wish.do](wish); } catch (error) { now.wrong ??= wordsOf(error); }
    send(200, JSON.stringify(state(say)));
  });
  // another program may have the port, or another person who is logged in on this computer: any will do, since it is opened by its address
  const listen = (at) => new Promise((done, fail) => { server.once('error', fail); server.listen(at, '127.0.0.1', () => { server.off('error', fail); done(); }); });
  await listen(port).catch(() => listen(0));
  origin = `http://127.0.0.1:${server.address().port}`;
  return { url: `${origin}/#${pass}`, close: () => server.close() };
}

function picture(words) {
  const qr = qrcode(0, 'M'); qr.addData(words); qr.make();
  const n = qr.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path d="${d}"/></svg>`)}`;
}

const HTML = ({ name, app: { name: app } }, port, t) => `<!doctype html><html lang="${t.lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name[t.key]}</title>
<style>:root{color-scheme:light dark;--ink:#24302c;--soft:#5d6b65;--back:#f6f8f4;--card:#fff;--line:#d5dfd7;--main:#1f5c47;--bad:#a12c2c}a{color:inherit}a.main{display:inline-block;padding:.6rem .9rem;border-radius:10px;background:var(--main);color:#fff;text-decoration:none}@media(prefers-color-scheme:dark){:root{--ink:#e9efeb;--soft:#a3b1aa;--back:#17201c;--card:#202b26;--line:#38463f;--main:#2f7d62;--bad:#f09a9a}}
*{box-sizing:border-box}body{font:16px/1.7 -apple-system,"Segoe UI","PingFang TC","Microsoft JhengHei","Noto Sans TC","Noto Sans CJK TC",sans-serif;max-width:40rem;margin:5vh auto;padding:0 1.2rem;color:var(--ink);background:var(--back)}h1{font-size:1.5rem;margin:0 0 .3rem}h2{font-size:1.1rem;margin:0 0 .4rem}section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:1rem 1.2rem;margin:1rem 0}p{margin:.4rem 0}.soft{color:var(--soft)}.bad{color:var(--bad)}
input,button{font:inherit;padding:.6rem .9rem;border-radius:10px;border:1px solid var(--line);background:var(--back);color:var(--ink)}input{width:100%}button{cursor:pointer}button.main{background:var(--main);color:#fff;border:0}button.plain{border:0;background:none;color:var(--soft);text-decoration:underline;padding:.3rem 0}.row{display:flex;gap:.6rem;align-items:center;flex-wrap:wrap}.row>input{flex:1}.code{font:600 1.7rem/1.4 ui-monospace,Menlo,monospace;letter-spacing:.06em}code{overflow-wrap:anywhere}img{width:11rem;border-radius:10px;display:block}ul{padding:0;margin:0;list-style:none}li{border-top:1px solid var(--line);padding:.6rem 0}[hidden]{display:none!important}</style>
<h1>${name[t.key]}</h1><p class="soft">${t.what}</p><p id="wrong" class="bad" role="alert" hidden></p>
<section id="way"><h2>${t.way}</h2><div id="ask"><p>${t.ngrok}</p><p class="soft">${t.token} <a href="https://dashboard.ngrok.com/get-started/your-authtoken" target="_blank" rel="noreferrer">${t.tokenAt}</a></p>
<div class="row"><input id="token" type="password" autocomplete="off" spellcheck="false" aria-label="${t.tokenBox}" placeholder="${t.tokenBox}"><button class="main" id="ngrok">${t.connect}</button></div>
<button class="plain" id="other">${t.other}</button><div id="own" hidden><p class="soft">${t.own(port)}</p><div class="row"><input id="at" inputmode="url" spellcheck="false" aria-label="${t.ownBox}" placeholder="https://"><button class="main" id="use">${t.use}</button></div></div></div>
<div id="has" hidden><p><code id="address"></code></p><p id="reach" class="soft"></p><div class="row"><button id="look">${t.look}</button><button class="plain" id="change">${t.change}</button></div></div></section>
<section id="pair" hidden><h2>${t.pair}</h2><div id="nocode"><p>${t.pairHow}</p><button class="main" id="make">${t.make}</button></div>
<div id="code" hidden><p>${t.scan(app)}</p><div class="row"><img id="qr" alt="${t.qr}"><div><p class="code" id="letters"></p><p class="soft" id="left"></p><button id="copy">${t.copyPair}</button> <button class="plain" id="stop">${t.stop}</button></div></div><p class="soft">${t.care}</p></div></section>
<section id="devices" hidden><h2>${t.devices}</h2><ul id="list"></ul></section>
<section id="ai" hidden><h2>${t.ai}</h2><p>${t.aiHow}</p><div class="row"><a class="main" id="claude" target="_blank" rel="noreferrer">${t.claude}</a><button id="copymcp">${t.copy}</button></div><p class="soft">${t.aiOther}<br><code id="mcp"></code></p><p class="soft">${t.aiCode}</p></section>
<section><h2>${t.know}</h2><p class="soft">${t.about} <a href="/licenses" target="_blank" rel="noreferrer">${t.licenses}</a></p><button class="plain" id="remove">${t.remove}</button><div id="sure" hidden><p>${t.sure}</p><div class="row"><button id="yes" class="bad">${t.yes}</button><button id="no">${t.no}</button></div></div><p id="bye" hidden>${t.bye}</p></section>
<script src="/page.js"></script></html>`;

const SCRIPT = (t) => `const t=${JSON.stringify(t)},$=(id)=>document.getElementById(id),show=(id,on)=>{$(id).hidden=!on};
const pass=location.hash.slice(1)||sessionStorage.getItem('pass')||'';sessionStorage.setItem('pass',pass);history.replaceState(null,'','/');
let changing=false,gone=false,last=null;
async function call(what,more){if(gone)return;try{const r=await fetch(what?'/do':'/state',what?{method:'POST',headers:{'x-pass':pass,'content-type':'application/json'},body:JSON.stringify({do:what,...more})}:{headers:{'x-pass':pass}});if(r.status===403)return wrong(t.old);draw(await r.json())}catch{wrong(t.gone)}}
function wrong(words){$('wrong').textContent=words||'';show('wrong',words)}
function draw(s){last=s;wrong(s.wrong);const set=s.on&&!changing;show('ask',!set);show('has',set);show('pair',s.on);show('ai',s.on&&s.devices.length);show('devices',s.devices.length);
$('address').textContent=s.at||'';$('mcp').textContent=s.mcp||'';if(s.claude)$('claude').href=s.claude;$('reach').textContent=s.reach===null?'':s.reach?t.reach:t.far;
show('code',s.code);show('nocode',!s.code);if(s.code){$('letters').textContent=s.code.shown;$('left').textContent=t.left[0]+Math.ceil(s.code.left/60)+t.left[1];if($('qr').src!==s.code.qr)$('qr').src=s.code.qr}
$('list').replaceChildren(...s.devices.map((d)=>{const li=document.createElement('li'),name=document.createElement('b'),more=document.createElement('p'),off=document.createElement('button');name.textContent=(d.name||t.device)+(d.here?t.here:t.away);more.className='soft';more.textContent=d.ais.length?t.ais+d.ais.join(t.and):t.none;off.textContent=t.forget;off.onclick=()=>call('forget',{id:d.id});li.append(name,more,off);return li}))}
const busy=async(button,work)=>{button.disabled=true;await work();button.disabled=false};
$('ngrok').onclick=(e)=>busy(e.target,async()=>{const token=$('token').value;await call('ngrok',{token});if(!last.wrong){$('token').value='';changing=false;await call('look')}});
$('use').onclick=(e)=>busy(e.target,async()=>{await call('own',{at:$('at').value});if(!last.wrong){changing=false;await call('look')}});
$('other').onclick=()=>show('own',$('own').hidden);$('change').onclick=()=>{changing=true;draw(last)};$('look').onclick=(e)=>busy(e.target,()=>call('look'));
$('make').onclick=()=>call('pair');$('stop').onclick=()=>call('unpair');const copy=(id,what)=>{const b=$(id),was=b.textContent;b.onclick=async()=>{await navigator.clipboard.writeText(what());b.textContent=t.copied;setTimeout(()=>{b.textContent=was},2000)}};copy('copy',()=>last.code.whole);copy('copymcp',()=>last.mcp);
$('remove').onclick=()=>show('sure',true);$('no').onclick=()=>show('sure',false);$('yes').onclick=async()=>{await call('remove');gone=true;show('sure',false);show('bye',true)};
call();setInterval(()=>{if(!document.hidden)call()},2000);`;
