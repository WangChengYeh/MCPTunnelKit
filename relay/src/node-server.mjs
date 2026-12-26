// Portable single-process adapter for the same relay core. Run behind a TLS
// reverse proxy. SQLite holds credential hashes/config only, not MCP payloads.
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import {dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {WebSocketServer} from 'ws';
import worker,{DeviceRelay,pathOf} from './worker.mjs';
import {publicOrigin,json,isToken} from './security.mjs';

export function createNodeRelay(env,{databasePath='data/relay.sqlite'}={}){
 if(!publicOrigin(env)||!isToken(env.ADMIN_TOKEN))throw Error('configure PUBLIC_ORIGIN HTTPS and a 64-hex ADMIN_TOKEN');
 if(databasePath!==':memory:')mkdirSync(dirname(databasePath),{recursive:true,mode:0o700});
 const db=new DatabaseSync(databasePath);
 if(databasePath!==':memory:')chmodSync(databasePath,0o600);
 db.exec('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, config TEXT NOT NULL)');
 const read=db.prepare('SELECT config FROM devices WHERE id=?');
 const write=db.prepare('INSERT INTO devices(id,config) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config');
 const del=db.prepare('DELETE FROM devices WHERE id=?');
 const engines=new Map();
 function engine(id){
  if(engines.has(id))return engines.get(id);
  // Unknown public IDs use ephemeral objects, not an unbounded retained map.
  const sockets=new Set();let gate=Promise.resolve();
  const ctx={
   storage:{get:async()=>{await gate;const v=read.get(id);return v?JSON.parse(v.config):undefined;},
    put:async(_,v)=>{write.run(id,JSON.stringify(v));engines.set(id,relay);},
    delete:async()=>{del.run(id);engines.delete(id);}},
   acceptWebSocket:ws=>sockets.add(ws),
   getWebSockets:()=>[...sockets],
   blockConcurrencyWhile(fn){const next=gate.then(fn);gate=next.catch(()=>{});return next;}
  };
  const relay=new DeviceRelay(ctx,env);
  relay.removeSocket=ws=>sockets.delete(ws);
  if(read.get(id))engines.set(id,relay);
  return relay;
 }
 env={...env,DEVICES:{idFromName:id=>id,get:engine}};
 function fromHttp(req){
  const url=new URL(req.url,env.PUBLIC_ORIGIN);
  // Never trust proxy Host or X-Forwarded headers for the OAuth audience.
  if(url.origin!==env.PUBLIC_ORIGIN)throw Error('bad_path');
  const method=req.method,body=method==='GET'||method==='HEAD'?undefined:Readable.toWeb(req);
  return new Request(url,{method,headers:req.headers,...(body?{body,duplex:'half'}:{})});
 }
 const server=createServer(async(req,res)=>{
  try{
   // WS is handled only on upgrade, never through a plain HTTP 101 response.
   const request=fromHttp(req);
   if(pathOf(new URL(request.url))?.kind==='mcp/ws'){res.writeHead(426);res.end();return;}
   const response=await worker.fetch(request,env);
   res.writeHead(response.status,Object.fromEntries(response.headers));
   if(response.body)Readable.fromWeb(response.body).pipe(res);else res.end();
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
 });
 const wss=new WebSocketServer({noServer:true,maxPayload:256*1024,perMessageDeflate:false});
 server.on('upgrade',async(req,socket,head)=>{
  function reject(status){socket.end(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);}
  try{
   const request=fromHttp(req),route=pathOf(new URL(request.url));
   if(!route||route.kind!=='mcp/ws'||new URL(request.url).search)return reject(404);
   const relay=engine(route.id),config=await relay.config(),status=await relay.authorizeSocket(request,config);
   if(status!==101)return reject(status);
   wss.handleUpgrade(req,socket,head,ws=>{
    let attachment;
    ws.serializeAttachment=a=>{attachment=structuredClone(a);};
    ws.deserializeAttachment=()=>structuredClone(attachment);
    relay.attachSocket(ws,config);
    ws.on('message',(data,binary)=>{void relay.webSocketMessage(ws,binary?data:String(data)).catch(()=>relay.closeSocket(ws,1008));});
    ws.on('close',()=>{relay.webSocketClose(ws);relay.removeSocket(ws);});
    ws.on('error',()=>relay.closeSocket(ws,1008));
   });
  }catch{reject(400);}
 });
 const close=()=>new Promise(resolve=>{for(const ws of wss.clients)ws.terminate();server.close(()=>{db.close();resolve();});});
 return {server,close};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {server,close}=createNodeRelay(process.env,{databasePath:process.env.RELAY_DB||'data/relay.sqlite'});
 server.listen(Number(process.env.PORT||8080),process.env.HOST||'127.0.0.1');
 for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>void close());
}
