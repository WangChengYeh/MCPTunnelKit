// Browser client for the extracted Yoga2 OAuth relay. Each instance has its own
// connection, pairing key, request IDs and consent; nothing is stored globally.
const token = value => typeof value==='string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const code = value => typeof value==='string' && /^[A-Z2-9]{8}$/.test(value);
const maxBody=64*1024, maxFrame=4*1024*1024;
const bytes=value=>new TextEncoder().encode(value).length;
const allowedHeaders=new Set(['mcp-protocol-version','mcp-method','mcp-name','content-type','accept']);

export function createMcpRelayClient({relayBase,authorized,authorizeRequest,dispatcher,
 WebSocketImpl=globalThis.WebSocket,fetchImpl=globalThis.fetch,documentImpl=globalThis.document,windowImpl=globalThis.window,onState=()=>{}}){
 const base=new URL(relayBase);
 if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||
    (base.pathname!=='/'&&! /^\/r\/[a-z][a-z0-9-]{0,47}\/?$/.test(base.pathname))||typeof authorized!=='function'||typeof authorizeRequest!=='function'||typeof dispatcher!=='function')throw Error('invalid_instance_profile');
 const root=base.href.replace(/\/$/,'');
 const mcpUrl=root+'/web/mcp', wsUrl=root.replace(/^https:/,'wss:')+'/api/remote/web';
 let socket=null,ready=false,opening=null,control=null,ping=null,heard=0,epoch=0,processing=0,ais=[],seen=new Set();
 const allowed=()=>{try{return authorized()===true&&(!documentImpl||documentImpl.visibilityState==='visible');}catch{return false;}};
 const status=()=>({connected:ready,mcpUrl,ais:[...ais]});
 const changed=()=>{try{onState(status());}catch{}};
 const visible=()=>{if(!allowed())stop();};
 const hide=()=>stop();
 function stop(){
  epoch++;ready=false;ais=[];seen=new Set();processing=0;
  clearInterval(ping);ping=null;
  documentImpl?.removeEventListener('visibilitychange',visible);windowImpl?.removeEventListener('pagehide',hide);
  if(opening){clearTimeout(opening.timer);opening.reject(Error('relay_stopped'));opening=null;}
  if(control){clearTimeout(control.timer);control.reject(Error('relay_stopped'));control=null;}
  const old=socket;socket=null;try{old?.close();}catch{}changed();
 }
 async function pair(pairCode){
  if(!allowed()||socket||!code(String(pairCode).replace(/[\s-]/g,'').toUpperCase()))throw Error('invalid_pairing');
  const headers={'content-type':'application/json'};
  if(/\.ngrok-free\.(app|dev)$/.test(base.hostname))headers['ngrok-skip-browser-warning']='1';
  const r=await fetchImpl(root+'/api/remote/web/pair',{method:'POST',headers,body:JSON.stringify({code:pairCode}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',...(globalThis.AbortSignal?.timeout?{signal:AbortSignal.timeout(12000)}:{})});
  if(!r.ok||!allowed())throw Error('pairing_failed');
  const answer=await r.json();if(!token(answer?.key)||!allowed())throw Error('pairing_failed');
  return answer.key; // host supplies secure per-instance storage; no automatic localStorage.
 }
 function start(key){
  if(socket||!token(key)||!allowed())return Promise.reject(Error('not_authorized_or_busy'));
  let ws;try{ws=new WebSocketImpl(wsUrl);}catch{return Promise.reject(Error('socket_failed'));}
  const run=++epoch;socket=ws;heard=Date.now();
  documentImpl?.addEventListener('visibilitychange',visible);windowImpl?.addEventListener('pagehide',hide);
  const result=new Promise((resolve,reject)=>{opening={resolve,reject,timer:setTimeout(stop,8000)};});
  const send=value=>{if(socket!==ws||run!==epoch||!allowed())return stop();ws.send(JSON.stringify(value));};
  const refuse=id=>send({id,status:503,type:'application/json',body:'{"error":"request not authorized, expired, or app unavailable"}'});
  ws.onopen=()=>send({key});
  ws.onerror=ws.onclose=()=>{if(socket===ws)stop();};
  ws.onmessage=async ({data})=>{
   if(socket!==ws||run!==epoch)return;
   if(!allowed()||typeof data!=='string'||bytes(data)>maxFrame)return stop();
   let message;try{message=JSON.parse(data);}catch{return stop();}
   if(!message||typeof message!=='object'||Array.isArray(message)||message.refused)return stop();
   heard=Date.now();
   if(typeof message.code==='string'||typeof message.key==='string'){
    const kind=typeof message.key==='string'?'key':'code';
    if(!ready||!control||control.kind!==kind||(kind==='key'?!token(message.key):!code(message.code)))return stop();
    const done=control;control=null;clearTimeout(done.timer);done.resolve(kind==='key'?message.key:{code:message.code,lasts:Math.min(300,Number(message.lasts)||0)});
    if(!message.state)return;
   }
   if(message.state){
    if(message.state.url!==mcpUrl||!Array.isArray(message.state.ais))return stop();
    ais=message.state.ais.filter(v=>typeof v==='string');
    ready=true;if(opening){clearTimeout(opening.timer);opening.resolve(status());opening=null;}changed();return;
   }
   if(!ready)return stop();
   if(typeof message.id!=='string'||! /^[a-f0-9]{16}$/.test(message.id))return stop();
   if(seen.has(message.id)||seen.size>=4096)return stop();seen.add(message.id);
   const {id,method,path,body,expiresAt}=message;
   const live=()=>socket===ws&&run===epoch&&allowed()&&Number.isSafeInteger(expiresAt)&&expiresAt>Date.now()&&expiresAt-Date.now()<=30000;
   if(!live()||method!=='POST'||path!=='/mcp'||typeof body!=='string'||bytes(body)>maxBody||processing>=8)return refuse(id);
   const headers={};for(const [name,value] of Object.entries(message.headers||{}))if(allowedHeaders.has(name.toLowerCase())&&typeof value==='string')headers[name.toLowerCase()]=value;
   let rpc;try{rpc=JSON.parse(body);}catch{return refuse(id);}
   let permitted=false;try{permitted=authorizeRequest({method,path,headers,rpc})===true;}catch{}
   if(!permitted||!live())return refuse(id);
   processing++;
   try{
    const answer=await dispatcher({method,path,headers,body});
    if(!live())return;
    if(!Number.isInteger(answer?.status)||answer.status<200||answer.status>599||typeof answer.body!=='string')return refuse(id);
    const type=answer.type||'application/json';
    if(typeof type!=='string'||type.length>200||/[\r\n]/.test(type))return refuse(id);
    const frame=JSON.stringify({id,status:answer.status,type,body:answer.body});
    if(bytes(frame)>maxFrame)return refuse(id);
    ws.send(frame);
   }catch{if(live())refuse(id);}
   finally{if(run===epoch)processing--;}
  };
  ping=setInterval(()=>{if(Date.now()-heard>60000||!allowed())stop();else if(ready)send({do:'state'});},25000);
  return result;
 }
 function request(kind){
  if(!ready||!socket||!allowed()||control)return Promise.reject(Error('not_authorized_or_busy'));
  return new Promise((resolve,reject)=>{
   control={kind,resolve,reject,timer:setTimeout(stop,8000)};
   try{socket.send(JSON.stringify({do:kind==='code'?'code':'new-key'}));}catch{stop();}
  });
 }
 return Object.freeze({pair,start,stop,status,requestLoginCode:()=>request('code'),rotateKey:()=>request('key')});
}
