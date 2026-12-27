// The page on this computer. It listens at 127.0.0.1 only, on a port of its own that the tunnel never forwards, and answers nobody without the secret in
// the address it was opened with: another program's page, or a web site that points its name here, learns nothing and can change nothing.
import http from 'node:http';
import qrcode from 'qrcode-generator';
import { secret } from '../core.mjs';

export async function createPage({ product, port, relayPort, now, kept, connect, shown, remove }) {
  const pass = secret(24); let origin = '', reach = null;
  const state = () => {
    const relay = now.relay, made = relay?.pairing.open(), at = relay?.home.origin;
    return { title: product.title, app: product.app.name, way: kept.way?.kind ?? null, at: at ?? kept.way?.at ?? null, mcp: at ? `${at}/mcp` : null, on: Boolean(relay), wrong: now.wrong, reach,
      code: made ? { shown: shown(made.code), left: Math.round((made.until - Date.now()) / 1000), whole: `${at} ${shown(made.code)}`, qr: picture(`${at} ${shown(made.code)}`) } : null, devices: relay?.list() ?? [], port: relayPort };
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
    remove() { setTimeout(() => remove().finally(() => process.exit(0)), 300); },
  };
  const server = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }); res.end(body); };
    if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) return send(403, '{}');
    if (req.method === 'GET' && req.url === '/') return send(200, HTML(product), 'text/html; charset=utf-8');
    if (req.method === 'GET' && req.url === '/page.js') return send(200, SCRIPT, 'text/javascript; charset=utf-8');
    if (req.headers['x-pass'] !== pass) return send(403, '{}');
    if (req.method === 'GET' && req.url === '/state') return send(200, JSON.stringify(state()));
    if (req.method !== 'POST' || req.url !== '/do') return send(404, '{}');
    let body = ''; for await (const part of req) { body += part; if (body.length > 4096) return req.destroy(); }
    try { const wish = JSON.parse(body); if (!Object.hasOwn(wishes, wish.do)) return send(400, '{}'); await wishes[wish.do](wish); } catch (error) { now.wrong ??= String(error?.message ?? error).slice(0, 300); }
    send(200, JSON.stringify(state()));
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

const HTML = ({ title, app: { name: app } }) => `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:light dark;--ink:#24302c;--soft:#5d6b65;--back:#f6f8f4;--card:#fff;--line:#d5dfd7;--main:#1f5c47;--bad:#a12c2c}@media(prefers-color-scheme:dark){:root{--ink:#e9efeb;--soft:#a3b1aa;--back:#17201c;--card:#202b26;--line:#38463f;--main:#2f7d62;--bad:#f09a9a}}
*{box-sizing:border-box}body{font:16px/1.7 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;max-width:40rem;margin:5vh auto;padding:0 1.2rem;color:var(--ink);background:var(--back)}h1{font-size:1.5rem;margin:0 0 .3rem}h2{font-size:1.1rem;margin:0 0 .4rem}section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:1rem 1.2rem;margin:1rem 0}p{margin:.4rem 0}.soft{color:var(--soft)}.bad{color:var(--bad)}
input,button{font:inherit;padding:.6rem .9rem;border-radius:10px;border:1px solid var(--line);background:var(--back);color:var(--ink)}input{width:100%}button{cursor:pointer}button.main{background:var(--main);color:#fff;border:0}button.plain{border:0;background:none;color:var(--soft);text-decoration:underline;padding:.3rem 0}.row{display:flex;gap:.6rem;align-items:center;flex-wrap:wrap}.row>input{flex:1}.code{font:600 1.7rem/1.4 ui-monospace,Menlo,monospace;letter-spacing:.06em}code{overflow-wrap:anywhere}img{width:11rem;border-radius:10px;display:block}ul{padding:0;margin:0;list-style:none}li{border-top:1px solid var(--line);padding:.6rem 0}[hidden]{display:none!important}</style>
<h1>${title}</h1><p class="soft">裝在這台電腦的中轉站：AI 問它，它轉給你的 App。</p><p id="wrong" class="bad" role="alert" hidden></p>
<section id="way"><h2>1. 給它一個網址</h2><div id="ask"><p>用 ngrok 給你的固定網址，免費方案就有：</p><p class="soft">在 ngrok 的網站開一個帳戶，複製「Your Authtoken」，貼在這裡。它只存在這台電腦。</p>
<div class="row"><input id="token" type="password" autocomplete="off" spellcheck="false" aria-label="ngrok 的 authtoken" placeholder="ngrok 的 authtoken"><button class="main" id="ngrok">連上</button></div>
<button class="plain" id="other">我自己有 https 網址</button><div id="own" hidden><p class="soft">把你的網址轉到這台電腦的 127.0.0.1:<span id="port"></span>，再填在這裡。</p><div class="row"><input id="at" inputmode="url" spellcheck="false" aria-label="你的 https 網址" placeholder="https://"><button class="main" id="use">使用</button></div></div></div>
<div id="has" hidden><p><code id="address"></code></p><p id="reach" class="soft"></p><div class="row"><button id="look">測試連線</button><button class="plain" id="change">換網址</button></div></div></section>
<section id="pair" hidden><h2>2. 讓 App 連上</h2><div id="nocode"><p>按下去會出現配對碼，10 分鐘內在 App 裡用一次。</p><button class="main" id="make">顯示配對碼</button></div>
<div id="code" hidden><p>在 ${app} 的 MCP 連線設定選「自己裝的 relay」，掃這個圖，或把網址和配對碼貼進去。</p><div class="row"><img id="qr" alt="網址和配對碼的 QR 圖"><div><p class="code" id="letters"></p><p class="soft" id="left"></p><button id="copy">複製網址和配對碼</button> <button class="plain" id="stop">取消</button></div></div><p class="soft">配對碼只給你自己的手機。別人叫你傳給他，不要給。</p></div></section>
<section id="devices" hidden><h2>連上的裝置</h2><ul id="list"></ul></section>
<section id="ai" hidden><h2>3. 讓 AI 連上</h2><p>在 Claude 或 ChatGPT 新增連接器，網址填：</p><p><code id="mcp"></code> <button id="copymcp">複製</button></p><p class="soft">登入頁要登入碼時，在 App 按「登入碼」。</p></section>
<section><h2>知道一下</h2><p class="soft">電腦睡著或關機時，AI 連不到 App。這台電腦登入後它會自己啟動。經過它的內容不會存下來；用 ngrok 的網址時，內容會經過 ngrok。</p><button class="plain" id="remove">從這台電腦移除</button><div id="sure" hidden><p>會停掉 relay，刪掉它的設定和登入，AI 就連不到 App 了。</p><div class="row"><button id="yes" class="bad">移除</button><button id="no">不要</button></div></div><p id="bye" hidden>已經移除，可以關掉這一頁。</p></section>
<script src="/page.js"></script></html>`;

const SCRIPT = `const $=(id)=>document.getElementById(id),show=(id,on)=>{$(id).hidden=!on};
const pass=location.hash.slice(1)||sessionStorage.getItem('pass')||'';sessionStorage.setItem('pass',pass);history.replaceState(null,'','/');
let changing=false,gone=false,last=null;
async function call(what,more){if(gone)return;try{const r=await fetch(what?'/do':'/state',what?{method:'POST',headers:{'x-pass':pass,'content-type':'application/json'},body:JSON.stringify({do:what,...more})}:{headers:{'x-pass':pass}});if(r.status===403)return wrong('這一頁過期了，重新打開程式。');draw(await r.json())}catch{wrong('relay 停了，重新打開程式。')}}
function wrong(words){$('wrong').textContent=words||'';show('wrong',words)}
function draw(s){last=s;wrong(s.wrong);const set=s.on&&!changing;show('ask',!set);show('has',set);show('pair',s.on);show('ai',s.on&&s.devices.length);show('devices',s.devices.length);
$('address').textContent=s.at||'';$('mcp').textContent=s.mcp||'';$('port').textContent=s.port;$('reach').textContent=s.reach===null?'':s.reach?'從外面連得到。':'從外面連不到。';
show('code',s.code);show('nocode',!s.code);if(s.code){$('letters').textContent=s.code.shown;$('left').textContent='還有 '+Math.ceil(s.code.left/60)+' 分鐘';if($('qr').src!==s.code.qr)$('qr').src=s.code.qr}
$('list').replaceChildren(...s.devices.map((d)=>{const li=document.createElement('li'),name=document.createElement('b'),more=document.createElement('p'),off=document.createElement('button');name.textContent=(d.name||'裝置')+(d.here?'：連著':'：App 沒打開');more.className='soft';more.textContent=d.ais.length?'可以操作它的 AI：'+d.ais.join('、'):'還沒有 AI 登入';off.textContent='不要這個裝置了';off.onclick=()=>call('forget',{id:d.id});li.append(name,more,off);return li}))}
const busy=async(button,work)=>{button.disabled=true;await work();button.disabled=false};
$('ngrok').onclick=(e)=>busy(e.target,async()=>{const token=$('token').value;await call('ngrok',{token});if(!last.wrong){$('token').value='';changing=false;await call('look')}});
$('use').onclick=(e)=>busy(e.target,async()=>{await call('own',{at:$('at').value});if(!last.wrong){changing=false;await call('look')}});
$('other').onclick=()=>show('own',$('own').hidden);$('change').onclick=()=>{changing=true;draw(last)};$('look').onclick=(e)=>busy(e.target,()=>call('look'));
$('make').onclick=()=>call('pair');$('stop').onclick=()=>call('unpair');$('copy').onclick=()=>navigator.clipboard.writeText(last.code.whole);$('copymcp').onclick=()=>navigator.clipboard.writeText(last.mcp);
$('remove').onclick=()=>show('sure',true);$('no').onclick=()=>show('sure',false);$('yes').onclick=async()=>{await call('remove');gone=true;show('sure',false);show('bye',true)};
call();setInterval(()=>{if(!document.hidden)call()},2000);`;
