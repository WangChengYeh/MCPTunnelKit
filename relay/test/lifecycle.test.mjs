import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrontendRelay} from '../client/frontend-relay.mjs';
const uuid='aabbccdd-1122-4455-8899-aabbccddeeff';
const frame=(method,params={})=>'000'+JSON.stringify({jsonrpc:'2.0',method,params});
const call=(nonce)=>'001'+JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_state'},__mcptunnelkitLease:nonce});
class FakeDocument extends EventTarget {
 visibilityState='visible';
 hide(){this.visibilityState='hidden';this.dispatchEvent(new Event('visibilitychange'));}
}
function fixture(){
 let ws,dispatches=0;
 const doc=new FakeDocument(),win=new EventTarget();
 class MockSocket {
  constructor(){ws=this;this.sent=[];queueMicrotask(()=>this.onopen?.());}
  send(value){this.sent.push(value);if(value.startsWith('{'))queueMicrotask(()=>this.onmessage?.({data:frame('notifications/relay_ready')}));}
  close(){this.onclose?.();}
  deliver(data){return this.onmessage?.({data});}
 }
 const client=createFrontendRelay({websocketUrl:'wss://relay.example/mcp/ws/test',deviceToken:'a'.repeat(64),authorized:()=>true,documentImpl:doc,windowImpl:win,WebSocketImpl:MockSocket,dispatcher:async (req)=>{
  dispatches++;const message=JSON.parse(req.body);assert.equal(Object.hasOwn(message,'__mcptunnelkitLease'),false);
  return {status:200,body:JSON.stringify({jsonrpc:'2.0',id:message.id,result:{}})};
 }});
 return {client,doc,win,socket:()=>ws,count:()=>dispatches};
}
test('hidden document immediately disconnects and requires explicit restart',async()=>{
 const f=fixture();await f.client.start();const socket=f.socket();f.doc.hide();
 assert.equal(f.client.status().phase,'stopped');
 await socket.deliver(frame('notifications/relay_probe',{nonce:uuid}));await socket.deliver(call(uuid));
 assert.equal(f.count(),0);await assert.rejects(f.client.start());
 f.doc.visibilityState='visible';assert.equal(f.client.status().phase,'stopped');
 await f.client.start();f.win.dispatchEvent(new Event('pagehide'));assert.equal(f.client.status().phase,'stopped');
});
test('expired probe cannot execute buffered call after runtime resumes',async()=>{
 const f=fixture();await f.client.start();const ws=f.socket();
 await ws.deliver(frame('notifications/relay_probe',{nonce:uuid}));
 assert.equal(ws.sent.at(-1),'000200'+JSON.stringify({nonce:uuid}));
 // Real time passes while the JS dispatcher is not given the buffered request.
 await new Promise(r=>setTimeout(r,2600));
 await ws.deliver(call(uuid));
 assert.equal(f.count(),0);assert.equal(f.client.status().phase,'failed');
});
test('lease single use, valid call works, replay denied',async()=>{
 const f=fixture();await f.client.start();const ws=f.socket();
 await ws.deliver(frame('notifications/relay_probe',{nonce:uuid}));await ws.deliver(call(uuid));
 assert.equal(f.count(),1);assert.match(ws.sent.at(-1),/^001200/);
 await ws.deliver(call(uuid));assert.equal(f.count(),1);assert.equal(f.client.status().phase,'failed');
});
