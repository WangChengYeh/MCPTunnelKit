import test from 'node:test';
import assert from 'node:assert/strict';
import {createMcpRelayClient} from './mcp-relay.mjs';
const key='a'.repeat(43);
class Doc extends EventTarget {visibilityState='visible';hide(){this.visibilityState='hidden';this.dispatchEvent(new Event('visibilitychange'));}}
function profile(id){
 let socket,allowed=true,calls=0;
 const documentImpl=new Doc(),windowImpl=new EventTarget(),relayBase='https://relay.example/r/'+id;
 class MockSocket{
  constructor(url){socket=this;this.url=url;this.sent=[];queueMicrotask(()=>this.onopen());}
  send(value){this.sent.push(JSON.parse(value));}
  close(){}
  receive(value){return this.onmessage({data:JSON.stringify(value)});}
 }
 const client=createMcpRelayClient({relayBase,documentImpl,windowImpl,WebSocketImpl:MockSocket,authorized:()=>allowed,
  authorizeRequest:({rpc})=>rpc.method==='tools/call'&&rpc.params.name==='get_state',
  dispatcher:async ({headers})=>{calls++;assert.equal(headers.authorization,undefined);return {status:200,body:'{"fixture":true}'};}});
 return {client,doc:documentImpl,socket:()=>socket,count:()=>calls,revoke:()=>{allowed=false;}};
}
async function open(x,id){
 const pending=x.client.start(key);
 await new Promise(r=>queueMicrotask(r));
 assert.deepEqual(x.socket().sent,[{key}]);
 await x.socket().receive({state:{url:'https://relay.example/r/'+id+'/web/mcp',ais:[]}});
 await pending;
}
const call=(id='0123456789abcdef',name='get_state',expiresAt=Date.now()+10000)=>({id,method:'POST',path:'/mcp',expiresAt,headers:{Authorization:'not-forwarded','mcp-name':name},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name}})});
test('multiple SDK instances have separate endpoints and credentials',async()=>{
 const a=profile('yoga'),b=profile('notes');
 try{
  await open(a,'yoga');await open(b,'notes');
  assert.notEqual(a.socket().url,b.socket().url);
  await a.socket().receive(call());assert.equal(a.count(),1);assert.equal(b.count(),0);
  await b.socket().receive(call());assert.equal(b.count(),1);
  a.doc.hide();assert.equal(a.client.status().connected,false);assert.equal(b.client.status().connected,true);
 }finally{a.client.stop();b.client.stop();}
});
test('expired commands, denied tools and replay never execute',async()=>{
 const p=profile('yoga');try{
  await open(p,'yoga');
  await p.socket().receive(call('0123456789abcdef','get_state',Date.now()-1));assert.equal(p.count(),0);
  await p.socket().receive(call('0123456789abcde0','delete_all'));assert.equal(p.count(),0);
  await p.socket().receive(call('0123456789abcde1'));assert.equal(p.count(),1);
  await p.socket().receive(call('0123456789abcde1'));assert.equal(p.count(),1);assert.equal(p.client.status().connected,false);
 }finally{p.client.stop();}
});

test('each instance emits login code and handles key rotation with state',async()=>{
 const p=profile('yoga');try{
  await open(p,'yoga');
  const login=p.client.requestLoginCode();
  assert.deepEqual(p.socket().sent.at(-1),{do:'code'});
  await p.socket().receive({code:'ABCDEFGH',lasts:300});
  assert.deepEqual(await login,{code:'ABCDEFGH',lasts:300});
  const rotate=p.client.rotateKey();
  assert.deepEqual(p.socket().sent.at(-1),{do:'new-key'});
  await p.socket().receive({key:'b'.repeat(43),state:{url:'https://relay.example/r/yoga/web/mcp',ais:[]}});
  assert.equal(await rotate,'b'.repeat(43));
  assert.equal(p.client.status().connected,true);
 }finally{p.client.stop();}
});
