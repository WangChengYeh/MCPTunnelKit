import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash, randomBytes} from 'node:crypto';
import tls from 'node:tls';
import WebSocket from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createMcpRelayClient} from './mcp-relay.mjs';

const json = (rpc, result) => ({status:200, body:JSON.stringify({jsonrpc:'2.0',id:rpc.id,result})});
const clientIdentity = {
 ChatGPT: {client_id:'https://chatgpt.com/oauth/mcp-client',redirect_uri:'https://chatgpt.com/connector_platform_oauth_redirect'},
 Claude: {client_id:'https://claude.ai/oauth/mcp-client',redirect_uri:'https://claude.ai/api/mcp/auth_callback'},
};

test('real JS client + HTTPS/WSS Python relay + MCP SDK: two isolated instances', {timeout:45000}, async t => {
 const dir=mkdtempSync(join(tmpdir(),'mcp-relay-e2e-')), cert=join(dir,'cert.pem'), key=join(dir,'key.pem');
 const originalCA=tls.getCACertificates('default'), clients={};
 let proc,exited;
 t.after(async()=>{
  for(const client of Object.values(clients))client.stop();
  if(proc){proc.kill();await exited;}
  tls.setDefaultCACertificates(originalCA);rmSync(dir,{recursive:true,force:true});
 });
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
 tls.setDefaultCACertificates([...originalCA,readFileSync(cert,'utf8')]); // trust only the generated test cert in this test process
 proc=spawn(process.env.PYTHON||'python3',[fileURLToPath(new URL('./fixtures/https_relay.py',import.meta.url)),dir,cert,key],{stdio:['ignore','pipe','pipe']});
 let diagnostic='';proc.stderr.on('data',data=>{diagnostic=(diagnostic+data).slice(-2000);});
 exited=once(proc,'exit');
 const out=createInterface({input:proc.stdout});
 const [{origin,pairs}]=await Promise.race([once(out,'line').then(([line])=>[JSON.parse(line)]),exited.then(()=>{throw Error('fixture exited: '+diagnostic);})]);
 const base=app=>origin+'/r/'+app;
 const resource=app=>base(app)+'/web/mcp';
 const appCalls={yoga:0,notes:0};
 for(const app of ['yoga','notes']){
  const site='https://'+app+'.example';
  class BrowserSocket extends WebSocket {constructor(url){super(url,{origin:site});}}
  clients[app]=createMcpRelayClient({
   relayBase:base(app),authorized:()=>true,
   WebSocketImpl:BrowserSocket,documentImpl:null,windowImpl:null,
   fetchImpl:(url,opts)=>{const headers=new Headers(opts.headers);headers.set('Origin',site);return fetch(url,{...opts,headers});},
   authorizeRequest:({rpc})=>['initialize','tools/list','server/discover','notifications/initialized','ping'].includes(rpc.method)||(rpc.method==='tools/call'&&rpc.params?.name===app+'_state'),
   dispatcher:async ({body})=>{
    const rpc=JSON.parse(body);
    switch(rpc.method){
     case 'initialize':return json(rpc,{protocolVersion:rpc.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:app,version:'1'}});
     case 'tools/list':return json(rpc,{tools:[{name:app+'_state',description:'Read fixture state',inputSchema:{type:'object'}}]});
     case 'server/discover':return json(rpc,{});
     case 'notifications/initialized':return {status:202,body:''};
     case 'ping':return json(rpc,{});
     case 'tools/call':return json(rpc,{content:[{type:'text',text:app+':'+(++appCalls[app])}]});
    }
    throw Error('unexpected method');
   },
  });
 }
 await assert.rejects(clients.notes.pair(pairs.yoga),/pairing_failed/);
 const yogaKey=await clients.yoga.pair(pairs.yoga), notesKey=await clients.notes.pair(pairs.notes);
 assert.notEqual(yogaKey,notesKey);
 await assert.rejects(clients.notes.start(yogaKey));
 await Promise.all([clients.yoga.start(yogaKey),clients.notes.start(notesKey)]);
 const postForm=(url,form)=>fetch(url,{method:'POST',body:new URLSearchParams(form),redirect:'manual'});
 async function authorize(app,provider){
  const identity=clientIdentity[provider], verifier=randomBytes(32).toString('base64url');
  const protectedMetadata=await (await fetch(origin+'/.well-known/oauth-protected-resource/r/'+app+'/web/mcp')).json();
  assert.equal(protectedMetadata.resource,resource(app));
  assert.deepEqual(protectedMetadata.authorization_servers,[base(app)]);
  const meta=await (await fetch(origin+'/.well-known/oauth-authorization-server/r/'+app)).json();
  assert.equal(meta.issuer,base(app));
  const query={...identity,response_type:'code',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',resource:resource(app),scope:'mcp:tools offline_access',state:randomBytes(16).toString('hex')};
  const login=await clients[app].requestLoginCode();
  const r=await postForm(meta.authorization_endpoint,{...query,code:login.code});
  assert.equal(r.status,302);
  const back=new URL(r.headers.get('Location'));
  assert.equal(back.origin+back.pathname,identity.redirect_uri);
  assert.equal(back.searchParams.get('state'),query.state);assert.equal(back.searchParams.get('iss'),base(app));
  const form={...identity,grant_type:'authorization_code',code:back.searchParams.get('code'),code_verifier:verifier,resource:resource(app)};
  assert.equal((await postForm(base(app==='yoga'?'notes':'yoga')+'/oauth/token',{...form,resource:resource(app==='yoga'?'notes':'yoga')})).status,400);
  const issued=await postForm(meta.token_endpoint,form);assert.equal(issued.status,200);return issued.json();
 }
 let yoga=await authorize('yoga','ChatGPT'),notes=await authorize('notes','ChatGPT');
 const claude=await authorize('yoga','Claude');
 const raw=(app,token,method='tools/list',params={})=>fetch(resource(app),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:42,method,params})});
 assert.equal((await raw('notes',yoga.access_token)).status,401);
 assert.equal((await raw('yoga',notes.access_token)).status,401);
 assert.equal((await raw('yoga',claude.access_token)).status,200);
 for(const [app,credentials] of [['yoga',yoga],['notes',notes]]){
  const ai=new Client({name:'fixture-mcp-host',version:'1'});
  try{
   await ai.connect(new StreamableHTTPClientTransport(new URL(resource(app)),{requestInit:{headers:{Authorization:'Bearer '+credentials.access_token}}}));
   assert.deepEqual((await ai.listTools()).tools.map(t=>t.name),[app+'_state']);
   for(let i=1;i<=3;i++)assert.equal((await ai.callTool({name:app+'_state',arguments:{}})).content[0].text,app+':'+i);
  }finally{await ai.close();}
 }
 // Both original provider identities can call the SAME app at the same time.
 const both=await Promise.all([yoga,claude].map(async credentials=>{
  const ai=new Client({name:'fixture-concurrent-host',version:'1'});
  try{
   await ai.connect(new StreamableHTTPClientTransport(new URL(resource('yoga')),{requestInit:{headers:{Authorization:'Bearer '+credentials.access_token}}}));
   return (await ai.callTool({name:'yoga_state',arguments:{}})).content[0].text;
  }finally{await ai.close();}
 }));
 assert.deepEqual(both.sort(),['yoga:4','yoga:5']);
 const renew=await postForm(base('yoga')+'/oauth/token',{client_id:clientIdentity.ChatGPT.client_id,grant_type:'refresh_token',refresh_token:yoga.refresh_token,resource:resource('yoga')});
 assert.equal(renew.status,200);const old=yoga;yoga=await renew.json();
 assert.equal((await raw('yoga',old.access_token)).status,401);
 clients.yoga.stop();
 // Wait for the real WebSocket close to be processed; do not replay a tool call.
 await new Promise(resolve=>setTimeout(resolve,150));
 const offline=await (await raw('yoga',yoga.access_token,'tools/call',{name:'yoga_state'})).json();
 assert.equal(offline.result.isError,true);assert.equal(appCalls.yoga,5);
 await clients.yoga.start(yogaKey);
 const rotated=await clients.yoga.rotateKey();assert.notEqual(rotated,yogaKey);
 assert.equal((await raw('yoga',yoga.access_token)).status,401);
 assert.equal((await raw('yoga',claude.access_token)).status,401);
 assert.equal((await raw('notes',notes.access_token)).status,200);
 assert.deepEqual(appCalls,{yoga:5,notes:3});
});
