// Browser-first FrontendMCP wire-compatible client for an existing MCP dispatcher.
// Uses the upstream framing rather than its automatic reconnect policy: the host
// owns explicit consent and lifecycle. No Node/native dependency, no model API.
const validToken = token=>typeof token==='string'&&/^[a-f0-9]{64}$/.test(token);
const permitted=['initialize','ping','tools/list','tools/call','notifications/initialized'];
const maxBody=64*1024, maxReply=256*1024;
export function createFrontendRelay({websocketUrl,deviceToken,dispatcher,authorized,WebSocketImpl=globalThis.WebSocket,documentImpl=globalThis.document,windowImpl=globalThis.window}) {
 const endpoint=new URL(websocketUrl);
 if(endpoint.protocol!=='wss:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||!validToken(deviceToken)||
    typeof dispatcher!=='function'||typeof authorized!=='function')throw Error('invalid_profile');
 let socket=null,phase='stopped',active=null,timer=null,epoch=0,lease=null;
 const allowed=()=>{try{return authorized()===true&&(!documentImpl||documentImpl.visibilityState==='visible');}catch{return false;}};
 const visibility=()=>{if(!allowed())stop();};
 const pagehide=()=>stop();
 function listen(){documentImpl?.addEventListener('visibilitychange',visibility);windowImpl?.addEventListener('pagehide',pagehide);}
 function unlisten(){documentImpl?.removeEventListener('visibilitychange',visibility);windowImpl?.removeEventListener('pagehide',pagehide);}
 const monotonic=()=>globalThis.performance?.now?.()??Date.now();
 function stop(){unlisten();lease=null;epoch++;clearTimeout(timer);timer=null;active?.reject(Error('relay_stopped'));active=null;const old=socket;socket=null;phase='stopped';try{old?.close();}catch{}}
 function fail(current,reason){if(socket!==current)return;unlisten();lease=null;epoch++;clearTimeout(timer);timer=null;socket=null;phase='failed';active?.reject(Error(reason));active=null;try{current.close();}catch{}}
 function start(){
  if(socket||!allowed())return Promise.reject(Error('relay_not_authorized_or_busy'));
  phase='connecting';const run=++epoch;
  return new Promise((resolve,reject)=>{
   active={resolve,reject};
   let ws;try{ws=new WebSocketImpl(endpoint.href);}catch{phase='failed';active=null;reject(Error('socket_unavailable'));return;}
   socket=ws;listen();timer=setTimeout(()=>fail(ws,'relay_start_timeout'),8000);
   ws.onopen=()=>{if(socket!==ws||!allowed())return fail(ws,'relay_not_authorized');ws.send(JSON.stringify({type:'auth',token:deviceToken,leaseV1:true}));};
   ws.onerror=()=>fail(ws,'relay_connection_failed');
   ws.onclose=()=>fail(ws,'relay_disconnected');
   ws.onmessage=async event=>{
    if(socket!==ws||run!==epoch)return;
    if(!allowed())return fail(ws,'relay_not_authorized');
    if(typeof event.data!=='string'||event.data.length>maxBody||new TextEncoder().encode(event.data).length>maxBody)return fail(ws,'relay_bad_frame');
    const correlation=event.data.slice(0,3);
    if(!/^[0-9a-f]{3}$/.test(correlation))return fail(ws,'relay_bad_frame');
    let request;try{request=JSON.parse(event.data.slice(3));}catch{return fail(ws,'relay_bad_frame');}
    if(correlation==='000'&&request?.method==='notifications/relay_ready'){
     if(phase==='connecting'){clearTimeout(timer);timer=null;phase='ready';active?.resolve({phase});active=null;}return;
    }
    if(correlation==='000'&&request?.method==='notifications/relay_probe'){
     const nonce=request.params?.nonce;
     if(phase!=='ready'||typeof nonce!=='string'||! /^[a-f0-9-]{36}$/.test(nonce))return fail(ws,'relay_bad_probe');
     lease={nonce,wall:Date.now(),mono:monotonic()};
     ws.send('000200'+JSON.stringify({nonce}));return;
    }
    if(phase!=='ready'||!request||request.jsonrpc!=='2.0'||!permitted.includes(request.method))return fail(ws,'relay_bad_request');
    // The lease is single-use and expires even if the WebView was suspended
    // after the probe but the request was buffered until the app reopened.
    const currentLease=lease;lease=null;
    const elapsed=currentLease?Date.now()-currentLease.wall:Infinity;
    if(!currentLease||request.__mcptunnelkitLease!==currentLease.nonce||elapsed<0||elapsed>2500||monotonic()-currentLease.mono>2500)return fail(ws,'relay_stale_request');
    delete request.__mcptunnelkitLease;
    if(request.method==='tools/call'&&request.params?.name!=='get_state')return fail(ws,'relay_tool_not_authorized');
    // Legacy Streamable HTTP JSON, no arbitrary URLs/headers and no new-protocol
    // headers fabricated. The host's existing dispatcher decides compatibility.
    if(request.params?._meta?.['io.modelcontextprotocol/protocolVersion']!==undefined)return fail(ws,'relay_unsupported_protocol');
    let result;
    try{result=await dispatcher({method:'POST',path:'/mcp',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify(request)});}
    catch{return fail(ws,'relay_dispatch_failed');}
    if(socket!==ws||run!==epoch)return;
    if(!allowed())return fail(ws,'relay_not_authorized');
    if(!Object.hasOwn(request,'id')){ws.send(correlation+'202');return;}
    if(result?.status!==200||typeof result.body!=='string'||new TextEncoder().encode(result.body).length>maxReply)return fail(ws,'relay_bad_response');
    let answer;try{answer=JSON.parse(result.body);}catch{return fail(ws,'relay_bad_response');}
    if(answer?.jsonrpc!=='2.0'||answer.id!==request.id)return fail(ws,'relay_bad_response');
    if(request.method==='tools/list'&&Array.isArray(answer.result?.tools))answer.result={tools:answer.result.tools.filter(t=>t?.name==='get_state')};
    ws.send(correlation+'200'+JSON.stringify(answer));
   };
  });
 }
 return Object.freeze({start,stop,status:()=>({phase})});
}
