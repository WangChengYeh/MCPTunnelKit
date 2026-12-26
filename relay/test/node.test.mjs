import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import WS from 'ws';
import {createNodeRelay} from '../src/node-server.mjs';
import {createFrontendRelay} from '../client/frontend-relay.mjs';
test('Portable Node relay uses same protocol + persisted device authorization',async()=>{
 const origin='https://yoga.example',pub='https://relay.example',admin='a'.repeat(64),id=crypto.randomUUID();
 const app=createNodeRelay({PUBLIC_ORIGIN:pub,ADMIN_TOKEN:admin},{databasePath:':memory:'});
 app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
 const base='http://127.0.0.1:'+app.server.address().port;
 const path='/mcp/'+id,adminPath='/admin/devices/'+id;
 const req=(path,method,token,body)=>fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let client;
 try{
 const made=await req(adminPath,'POST',admin,{provider:'claude',origin,ttlHours:1,allowedTools:['get_state']});
 assert.equal(made.status,201);const profile=await made.json();
 assert.equal((await req(path,'DELETE')).status,401);
 assert.equal((await req(path,'POST',profile.deviceToken,{jsonrpc:'2.0',id:1,method:'tools/list'})).status,401);
 let suspended=false;
 class LocalSocket extends WS{
  constructor(url){super(url.replace('wss://relay.example',base.replace('http','ws')),{origin});}
  send(data,...args){if(suspended&&String(data).startsWith('000200'))return;return super.send(data,...args);}
 }
 let count=0;
 client=createFrontendRelay({websocketUrl:'wss://relay.example/mcp/ws/'+id,deviceToken:profile.deviceToken,authorized:()=>true,WebSocketImpl:LocalSocket,dispatcher:async request=>{
  const message=JSON.parse(request.body);
  return {status:200,body:JSON.stringify({jsonrpc:'2.0',id:message.id,result:{content:[{type:'text',text:String(++count)}]}})};
 }});
 await client.start();
 const call={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_state',arguments:{}}};
 const r=await req(path,'POST',profile.connectorToken,call);assert.equal(r.status,200);assert.equal((await r.json()).result.content[0].text,'1');
 assert.equal((await req(path,'POST',profile.connectorToken,{...call,params:{name:'camera_picture'}})).status,403);
 // Simulate a suspended JS runtime / apparently open socket, but no probe reply.
 suspended=true;
 const offline=await req(path,'POST',profile.connectorToken,{...call,id:2});
 assert.equal(offline.status,503);assert.match((await offline.json()).error.message,/No tool was dispatched/);
 assert.equal(count,1);
 client.stop();
 suspended=false;
 await client.start();
 const resumed=await req(path,'POST',profile.connectorToken,{...call,id:3});assert.equal(resumed.status,200);
 assert.equal(count,2);
 assert.equal((await req(adminPath,'DELETE',admin)).status,200);
 assert.equal((await req(path,'POST',profile.connectorToken,call)).status,401);
 }finally{client?.stop();await app.close();}
});
