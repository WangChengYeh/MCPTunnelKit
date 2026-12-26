import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import WS from 'ws';
import { createFrontendRelay } from '../client/frontend-relay.mjs';
import { FrontendMCPServer } from 'frontendmcp';
import { z } from 'zod';
import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from 'jose';
import { authorizedOAuth } from '../src/security.mjs';
const admin='a'.repeat(64), origin='https://yoga.example', publicOrigin='https://relay.example';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const rpc=(method,id=1,params={})=>({jsonrpc:'2.0',method,id,params});
const wait=async f=>{for(let i=0;i<100;i++){if(f())return;await delay(20);}throw Error('timeout');};
test('Worker: real workerd, authorization, device isolation, protocol and revocation',async()=>{
 const out=await build({entryPoints:['src/worker.mjs'],bundle:true,platform:'browser',format:'esm',write:false});
 const mf=new Miniflare({modules:[{type:'ESModule',path:'worker.mjs',contents:out.outputFiles[0].text}],durableObjects:{DEVICES:{className:'DeviceRelay',useSQLite:true}},bindings:{ADMIN_TOKEN:admin,PUBLIC_ORIGIN:publicOrigin,ALLOW_LEGACY_FIXTURE:'1'},compatibilityDate:'2025-05-05'});
 const clients=[];
 try{
 const address=await mf.ready;
 const id=crypto.randomUUID(),other=crypto.randomUUID();
 const req=(path,{method='GET',token,body}={})=>mf.dispatchFetch(publicOrigin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),Accept:'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const p='/mcp/'+id,adminPath='/admin/devices/'+id;
 const config={origin,provider:'claude',ttlHours:1,allowedTools:['get_state']};
 assert.equal((await req(adminPath,{method:'POST',body:config})).status,403);
 assert.equal((await req(adminPath,{method:'POST',token:admin,body:{...config,allowedTools:['camera_picture']}})).status,400);
 const made=await req(adminPath,{method:'POST',token:admin,body:config});assert.equal(made.status,201);const profile=await made.json();
 assert.notEqual(profile.deviceToken,profile.connectorToken);
 const post=(body,token=profile.connectorToken,path=p)=>req(path,{method:'POST',token,body});
 assert.equal((await req(p,{method:'DELETE'})).status,401);
 assert.equal((await req(p,{method:'DELETE',token:profile.connectorToken})).status,405);
 assert.equal((await post(rpc('tools/list'),profile.deviceToken)).status,401);
 assert.equal((await post(rpc('tools/list'),profile.connectorToken,'/mcp/'+other)).status,401);
 assert.equal((await post(rpc('tools/list'))).status,503);
 assert.equal((await post(rpc('tools/call',1,{name:'camera_picture'}))).status,403);
 class LocalSocket extends WS{constructor(url){super(url.replace('wss://relay.example','ws://'+address.host),{origin});clients.push(this);}}
 // Wrong origin cannot upgrade.
 const blocked=new WS('ws://'+address.host+'/mcp/ws/'+id,{origin:'https://wrong.example'});clients.push(blocked);
 await new Promise((resolve,reject)=>{blocked.on('unexpected-response',(_,res)=>{assert.equal(res.statusCode,403);resolve();});blocked.on('error',()=>{});blocked.on('open',()=>reject(Error('wrong origin accepted')));});
 // Wrong device token cannot register (and never forwards data).
 const wrong=createFrontendRelay({websocketUrl:publicOrigin.replace('https','wss')+'/mcp/ws/'+id,deviceToken:'f'.repeat(64),dispatcher:()=>{throw Error('unauthorized dispatch');},authorized:()=>true,WebSocketImpl:LocalSocket});
 await assert.rejects(wrong.start());
 let calls=0,consent=true;
 const bridge=createFrontendRelay({websocketUrl:'wss://relay.example/mcp/ws/'+id,deviceToken:profile.deviceToken,authorized:()=>consent,WebSocketImpl:LocalSocket,dispatcher:async request=>{
  assert.equal(request.path,'/mcp');assert.equal(request.headers.authorization,undefined);
  const msg=JSON.parse(request.body);
  let result={};
  if(msg.method==='initialize')result={protocolVersion:'2025-11-25',capabilities:{tools:{},sampling:{}},serverInfo:{name:'fixture',version:'1'}};
  if(msg.method==='tools/list')result={tools:[{name:'get_state',inputSchema:{type:'object'}},{name:'camera_picture',inputSchema:{type:'object'}}]};
  if(msg.method==='tools/call')result={content:[{type:'text',text:String(++calls)}]};
  return {status:200,body:JSON.stringify({jsonrpc:'2.0',id:msg.id,result})};
 }});
 try{
 await bridge.start();assert.equal(bridge.status().phase,'ready');
 const init=await (await post(rpc('initialize',1))).json();assert.deepEqual(init.result.capabilities,{tools:{}});
 const note=await post({jsonrpc:'2.0',method:'notifications/initialized'});assert.equal(note.status,202);
 const list=await (await post(rpc('tools/list',2))).json();assert.deepEqual(list.result.tools.map(x=>x.name),['get_state']);
 for(let i=1;i<=3;i++){const r=await (await post(rpc('tools/call',2+i,{name:'get_state',arguments:{}}))).json();assert.equal(r.result.content[0].text,String(i));}
 assert.equal((await post(rpc('tools/call',8,{name:'do_steps'}))).status,403);
 assert.equal(calls,3);
 const revoked=await req(adminPath,{method:'DELETE',token:admin});assert.equal(revoked.status,200);
 await wait(()=>bridge.status().phase==='failed');
 assert.equal((await post(rpc('tools/list'))).status,401);
 }finally{consent=false;bridge.stop();}
 // Existing upstream npm client speaks the same first-packet auth and frames.
 const id2=crypto.randomUUID();
 const p2=await (await req('/admin/devices/'+id2,{method:'POST',token:admin,body:{...config,allowLegacyFixture:true}})).json();
 const original=globalThis.WebSocket;
 globalThis.WebSocket=LocalSocket;
 let upstream;
 try{
 upstream=new FrontendMCPServer({name:'fixture',version:'1',frontendMCP:{uuid:id2,authorizationToken:p2.deviceToken,mcpServerUrl:publicOrigin+'/mcp',websocketUrl:'wss://relay.example/mcp/ws'}});
 upstream.registerTool('get_state',{description:'fixture',inputSchema:z.object({})},async()=>({content:[{type:'text',text:'upstream ok'}]}));
 await upstream.connect();
 let initResponse;
 for(let i=0;i<20;i++){initResponse=await post(rpc('initialize',11,{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}}),p2.connectorToken,'/mcp/'+id2);if(initResponse.status===200)break;await delay(50);}
 assert.equal(initResponse.status,200);
 const list=await (await post(rpc('tools/list',12),p2.connectorToken,'/mcp/'+id2)).json();assert.equal(list.result.tools[0].name,'get_state');
 const result=await (await post(rpc('tools/call',13,{name:'get_state',arguments:{}}),p2.connectorToken,'/mcp/'+id2)).json();assert.equal(result.result.content[0].text,'upstream ok');
 }finally{await upstream?.close();globalThis.WebSocket=original;}
 }finally{for(const s of clients){try{s.terminate();}catch{}}await mf.dispose();}
});
test('External OAuth resource verification: issuer/audience/subject/scope/expiry',async()=>{
 const {privateKey,publicKey}=await generateKeyPair('RS256');const key=await exportJWK(publicKey);key.kid='test';
 const jwks=createLocalJWKSet({keys:[key]});
 const env={OAUTH_ISSUER:'https://id.example',OAUTH_JWKS_URL:'https://id.example/jwks'};
 const config={oauthSubject:'owner'},resource='https://relay.example/mcp/id';
 async function token({sub='owner',aud=resource,scope='mcp:tools',issuer=env.OAUTH_ISSUER,exp='10m'}={}){
  return new SignJWT({scope}).setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer(issuer).setAudience(aud).setSubject(sub).setIssuedAt().setExpirationTime(exp).sign(privateKey);
 }
 assert.equal(await authorizedOAuth(await token(),config,env,resource,jwks),true);
 for(const opts of [{sub:'other'},{aud:'https://other.example'},{scope:'read'},{issuer:'https://wrong.example'},{exp:'-1s'},{exp:'2h'}]){
  assert.equal(await authorizedOAuth(await token(opts),config,env,resource,jwks),false);
 }
 assert.equal(await authorizedOAuth(await token(),config,{},resource,jwks),false);
});
