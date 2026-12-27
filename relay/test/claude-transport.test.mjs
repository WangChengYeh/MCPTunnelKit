import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WS from 'ws';
import {createNodeRelay} from '../src/node-server.mjs';
import {createFrontendRelay} from '../client/frontend-relay.mjs';
import {createFixtureDispatcher,fixtureProfile} from '../scripts/claude-fixture.mjs';

// This is a standards-client interoperability test, not Anthropic or Claude.
test('Official MCP SDK: fixed Bearer, initialize, list, three calls, revoke',async()=>{
 const origin='https://yoga.example',publicOrigin='https://relay.example',admin='b'.repeat(64),id=crypto.randomUUID();
 const app=createNodeRelay({PUBLIC_ORIGIN:publicOrigin,ADMIN_TOKEN:admin},{databasePath:':memory:'});
 app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
 const base='http://127.0.0.1:'+app.server.address().port,path='/mcp/'+id,adminPath='/admin/devices/'+id;
 let bridge,client,unauthorized;
 const evidence=[];let callCount=0;const fixture=createFixtureDispatcher();
 const makeClient=(token)=>{
   const c=new Client({name:'mcptunnelkit-protocol-test',version:'1.0.0'});
   c.onerror=()=>{}; // SDK may report optional SSE stream rejection, which is allowed.
   const transport=new StreamableHTTPClientTransport(new URL(base+path),{
     requestInit:{headers:{Authorization:'Bearer '+token}},
     reconnectionOptions:{maxRetries:0,initialReconnectionDelay:100,maxReconnectionDelay:100,reconnectionDelayGrowFactor:1},
     fetch:async(url,init)=>{
      const req=new Request(url,init);
      assert.equal(req.headers.get('Authorization'),'Bearer '+token);
      evidence.push({method:req.method,version:req.headers.get('MCP-Protocol-Version')});
      return fetch(req);
     }
   });
   return {c,transport};
 };
 try{
  const created=await fetch(base+adminPath,{method:'POST',headers:{Authorization:'Bearer '+admin,'Content-Type':'application/json'},body:JSON.stringify({provider:'claude',origin,ttlHours:1,allowedTools:['get_state']})});
  assert.equal(created.status,201);const profile=await created.json();
  class LocalSocket extends WS{constructor(url){super(url.replace('wss://relay.example',base.replace('http','ws')),{origin});}}
  bridge=createFrontendRelay({websocketUrl:'wss://relay.example/mcp/ws/'+id,deviceToken:profile.deviceToken,authorized:()=>true,WebSocketImpl:LocalSocket,dispatcher:async request=>{
   if(JSON.parse(request.body).method==='tools/call')callCount++;
   return fixture(request);
  }});
  await bridge.start();
  const wrong=makeClient(profile.deviceToken);unauthorized=wrong.c;
  await assert.rejects(unauthorized.connect(wrong.transport));
  const good=makeClient(profile.connectorToken);client=good.c;
  await client.connect(good.transport);assert.equal(good.transport.protocolVersion,'2025-11-25');
  assert.equal(good.transport.sessionId,undefined);
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name),['get_state']);
  for(let i=1;i<=3;i++){
   const result=await client.callTool({name:'get_state',arguments:{}});
   assert.equal(result.content[0].text,'MCPTunnelKit synthetic fixture call '+i);
  }
  assert.equal(callCount,3);
  assert.ok(evidence.some(x=>x.method==='POST'&&x.version==='2025-11-25'));
  const revoke=await fetch(base+adminPath,{method:'DELETE',headers:{Authorization:'Bearer '+admin}});
  assert.equal(revoke.status,200);
  await assert.rejects(client.callTool({name:'get_state',arguments:{}}));
  assert.equal(callCount,3);
 }finally{
  await client?.close();await unauthorized?.close();bridge?.stop();await app.close();
 }
});

test('fixture profile rejects insecure endpoint, wrong route and URL credentials',()=>{
 const env={MCP_FIXTURE_WSS:'wss://relay.example/mcp/ws/'+crypto.randomUUID(),MCP_FIXTURE_DEVICE_TOKEN:'a'.repeat(64),MCP_FIXTURE_ORIGIN:'https://fixture.example'};
 assert.equal(fixtureProfile(env).origin,env.MCP_FIXTURE_ORIGIN);
 for(const wss of [env.MCP_FIXTURE_WSS.replace('wss:','ws:'),env.MCP_FIXTURE_WSS+'?token=bad',env.MCP_FIXTURE_WSS.replace('/ws/','/'),env.MCP_FIXTURE_WSS.replace('relay.example','a@relay.example')])assert.throws(()=>fixtureProfile({...env,MCP_FIXTURE_WSS:wss}));
});
