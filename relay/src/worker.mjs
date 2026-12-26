import {MAX_REQUEST,MAX_RESPONSE,validId,randomToken,hash,eq,bearer,isToken,safeOrigin,publicOrigin,oauthConfig,authorizedOAuth,readText,json} from './security.mjs';
const tools = new Set(['get_state']); // alpha: no delegation, camera, mic, or mutation
const timeoutMs = 12_000;
const probeTimeoutMs = 1_500;
const maxConnections = 4;
const open = ws => ws.readyState===1;
const deny = () => json(403,{error:'forbidden'});
const unavailable = () => json(503,{error:'device_offline'});
const validRpcId = id => (typeof id==='string'&&id.length<=128)||(typeof id==='number'&&Number.isSafeInteger(id));
const rpcError=(status,id,code,message)=>json(status,{jsonrpc:'2.0',id:id??null,error:{code,message}});
export function pathOf(url) {const m=url.pathname.match(/^\/(admin\/devices|mcp\/ws|mcp)\/([^/]+)$/);return m&&validId(m[2])?{kind:m[1],id:m[2]}:null;}
async function adminAuthorized(req,env) {const token=bearer(req);return isToken(env.ADMIN_TOKEN)&&isToken(token)&&eq(await hash(token),await hash(env.ADMIN_TOKEN));}
function authChallenge(env,id) {
 const origin=publicOrigin(env), o=oauthConfig(env);
 const header=o&&origin?`Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp/${id}"`:'Bearer';
 return json(401,{error:'unauthorized'},{'WWW-Authenticate':header});
}
export default {
 async fetch(request,env) {
  const url=new URL(request.url),origin=publicOrigin(env);
  if(!origin)return json(503,{error:'relay_not_configured'});
  const m=url.pathname.match(/^\/\.well-known\/oauth-protected-resource\/mcp\/([^/]+)$/);
  if(m&&validId(m[1])&&request.method==='GET'){
   const o=oauthConfig(env); if(!o)return json(404,{error:'not_found'});
   return json(200,{resource:`${origin}/mcp/${m[1]}`,authorization_servers:[o.issuer],scopes_supported:['mcp:tools'],bearer_methods_supported:['header']});
  }
  const route=pathOf(url);
  if(!route||url.search)return json(404,{error:'not_found'});
  if(route.kind==='admin/devices'&&!await adminAuthorized(request,env))return deny();
  const id=env.DEVICES.idFromName(route.id);
  return env.DEVICES.get(id).fetch(request);
 }
};
export class DeviceRelay {
 constructor(ctx,env) {this.ctx=ctx;this.env=env;this.pending=null;this.busy=false;this.authTimers=new Map();}
 async config(){return this.ctx.storage.get('config');}
 active(config){return !!config&&config.expiresAt>Date.now();}
 closeSocket(ws,code=1000){try{ws.close(code,'relay closed');}catch{}}
 invalidate(){if(this.pending)this.finish(null);for(const ws of this.ctx.getWebSockets())this.closeSocket(ws,1008);}
 finish(value){const p=this.pending;if(!p)return;this.pending=null;clearTimeout(p.timer);p.resolve(value);}
 async provision(request){
  if(!await adminAuthorized(request,this.env))return deny();
  if(request.method==='DELETE'){
   await this.ctx.blockConcurrencyWhile(async()=>{await this.ctx.storage.delete('config');this.invalidate();});
   return json(200,{revoked:true});
  }
  if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
  let data;try{data=JSON.parse(await readText(request,4096));}catch{return json(400,{error:'invalid_config'});}
  if(!data||(data.allowLegacyFixture!==undefined&&(typeof data.allowLegacyFixture!=='boolean'||(data.allowLegacyFixture&&this.env.ALLOW_LEGACY_FIXTURE!=='1')))||!['claude','chatgpt'].includes(data.provider)||!safeOrigin(data.origin)||
    !Array.isArray(data.allowedTools)||data.allowedTools.length!==1||!tools.has(data.allowedTools[0])||
    !Number.isInteger(data.ttlHours)||data.ttlHours<1||data.ttlHours>168||
    (data.provider==='chatgpt'&&(!oauthConfig(this.env)||typeof data.oauthSubject!=='string'||!data.oauthSubject||data.oauthSubject.length>256)))
   return json(400,{error:'invalid_config'});
  const deviceToken=randomToken(),connectorToken=data.provider==='claude'?randomToken():null;
  const config={generation:crypto.randomUUID(),deviceHash:await hash(deviceToken),
   connectorHash:connectorToken?await hash(connectorToken):null,oauthSubject:data.provider==='chatgpt'?data.oauthSubject:null,
   provider:data.provider,origin:data.origin,allowedTools:data.allowedTools,allowLegacyFixture:data.allowLegacyFixture===true,expiresAt:Date.now()+data.ttlHours*3600_000};
  await this.ctx.blockConcurrencyWhile(async()=>{await this.ctx.storage.put('config',config);this.invalidate();});
  return json(201,{deviceToken,...(connectorToken?{connectorToken}:{}),expiresAt:config.expiresAt});
 }
 async authorizeSocket(request,config) {
  if(!this.active(config))return 401;
  if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket'||request.headers.get('Origin')!==config.origin)return 403;
  if(this.ctx.getWebSockets().filter(open).length>=maxConnections)return 429;
  return 101;
 }
 attachSocket(server,config) {
  this.ctx.acceptWebSocket(server);
  server.serializeAttachment({authorized:false,generation:config.generation,origin:config.origin,seq:0,authDeadline:Date.now()+5000});
  const timer=setTimeout(()=>{this.authTimers.delete(server);if(!server.deserializeAttachment()?.authorized)this.closeSocket(server,1008);},5000);
  this.authTimers.set(server,timer);
 }
 async fetch(request){
  const route=pathOf(new URL(request.url));if(!route)return json(404,{error:'not_found'});
  if(route.kind==='admin/devices')return this.provision(request);
  const config=await this.config();
  if(!this.active(config))return authChallenge(this.env,route.id);
  if(route.kind==='mcp/ws'){
   const status=await this.authorizeSocket(request,config);
   if(status!==101)return json(status,{error:'upgrade_rejected'});
   const pair=new WebSocketPair(),client=pair[0],server=pair[1];
   this.attachSocket(server,config);
   return new Response(null,{status:101,webSocket:client});
  }
  const token=bearer(request),origin=publicOrigin(this.env);
  const authorized=config.provider==='claude'?isToken(token)&&eq(await hash(token),config.connectorHash):
    await authorizedOAuth(token,config,this.env,`${origin}/mcp/${route.id}`);
  if(!authorized)return authChallenge(this.env,route.id);
  // Re-check generation after asynchronous token verification / token hashing.
  const latest=await this.config();if(!this.active(latest)||latest.generation!==config.generation)return authChallenge(this.env,route.id);
  if(request.method!=='POST')return json(405,{error:'stateless_post_only'},{Allow:'POST'});
  const accept=request.headers.get('Accept')||'*/*';
  if(!accept.includes('application/json')&&!accept.includes('*/*'))return json(406,{error:'json_response_required'});
  if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return json(415,{error:'json_required'});
  let message,body;try{body=await readText(request,MAX_REQUEST);message=JSON.parse(body);}catch{return rpcError(400,null,-32700,'Invalid or oversized request');}
  if(!message||Array.isArray(message)||Object.hasOwn(message,'__mcptunnelkitLease')||message.jsonrpc!=='2.0'||typeof message.method!=='string')return rpcError(400,null,-32600,'Invalid request');
  const notice=message.method==='notifications/initialized'&&!Object.hasOwn(message,'id');
  const allowed=['initialize','ping','tools/list','tools/call'];
  if(!notice&&(!allowed.includes(message.method)||!validRpcId(message.id)))return rpcError(400,message.id,-32600,'Unsupported request');
  if(message.method==='tools/call'&&(!config.allowedTools.includes(message.params?.name)||!tools.has(message.params?.name)))return rpcError(403,message.id,-32602,'Tool not permitted');
  if(message.method==='tools/call'&&message.params?.arguments!==undefined&&(!message.params.arguments||Array.isArray(message.params.arguments)||typeof message.params.arguments!=='object'))return rpcError(400,message.id,-32602,'Invalid arguments');
  // Read current generation again; a rotation may have occurred while reading body.
  const now=await this.config();if(!this.active(now)||now.generation!==config.generation)return authChallenge(this.env,route.id);
  if(this.busy||this.pending)return json(429,{error:'one_request_at_a_time'},{'Retry-After':'1'});
  const socket=this.ctx.getWebSockets().find(ws=>open(ws)&&ws.deserializeAttachment()?.authorized&&ws.deserializeAttachment()?.generation===config.generation&&(ws.deserializeAttachment()?.leaseV1||(config.allowLegacyFixture&&this.env.ALLOW_LEGACY_FIXTURE==='1')));
  if(!socket)return notice?new Response(null,{status:202}):rpcError(503,message.id,-32001,'Yoga2 is offline or backgrounded; open Yoga2 and retry explicitly. No tool was dispatched.');
  this.busy=true;
  try{
  let a=socket.deserializeAttachment(),nonce=null;
  if(a.leaseV1){
   nonce=crypto.randomUUID();
   const alive=await new Promise(resolve=>{
    const timer=setTimeout(()=>this.finish(null),probeTimeoutMs);
    this.pending={kind:'probe',socket,id:'000',nonce,resolve,timer};
    try{socket.send('000'+JSON.stringify({jsonrpc:'2.0',method:'notifications/relay_probe',params:{nonce}}));}catch{this.finish(null);}
   });
   if(!alive){this.closeSocket(socket,1008);return notice?new Response(null,{status:202}):rpcError(503,message.id,-32001,'Yoga2 did not respond; open Yoga2 in the foreground and retry explicitly. No tool was dispatched.');}
   const current=await this.config();
   if(!this.active(current)||current.generation!==config.generation)return authChallenge(this.env,route.id);
   a=socket.deserializeAttachment();
   if(!open(socket)||!a?.authorized||a.generation!==config.generation)return unavailable();
   body=JSON.stringify({...message,__mcptunnelkitLease:nonce});
  }
  if(a.seq>=4095){this.closeSocket(socket,1012);return unavailable();}
  a.seq++;socket.serializeAttachment(a);const id=a.seq.toString(16).padStart(3,'0');
  // Never reuse a relay request ID on a connection; late results cannot match another call.
  if(notice){try{socket.send(id+body);}catch{return unavailable();}return new Response(null,{status:202,headers:{'Cache-Control':'no-store'}});}
  const result=await new Promise(resolve=>{
    const timer=setTimeout(()=>this.finish(null),timeoutMs);
    this.pending={kind:'call',socket,id,rpcId:message.id,method:message.method,resolve,timer};
    try{socket.send(id+body);}catch{this.finish(null);}
  });
  if(!result)return rpcError(504,message.id,-32000,'Device unavailable or outcome unknown; do not retry automatically');
  const after=await this.config();if(!this.active(after)||after.generation!==config.generation)return authChallenge(this.env,route.id);
  if(result.error)return json(200,{jsonrpc:'2.0',id:message.id,error:{code:-32000,message:'Local MCP error'}});
  let response=result.result;
  if(message.method==='tools/list'){
    if(!response||!Array.isArray(response.tools))return rpcError(502,message.id,-32000,'Malformed local tool list');
    response={tools:response.tools.filter(t=>t&&config.allowedTools.includes(t.name)&&tools.has(t.name)).map(t=>({name:t.name,description:t.description,inputSchema:t.inputSchema}))};
  }
  if(message.method==='initialize'){
    if(!response||typeof response.protocolVersion!=='string')return rpcError(502,message.id,-32000,'Malformed initialization');
    response={protocolVersion:response.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'MCPTunnelKit',version:'0.2.0'}};
  }
  return json(200,{jsonrpc:'2.0',id:message.id,result:response});
  }finally{this.busy=false;}
 }
 async webSocketMessage(ws,message) {
  const a=ws.deserializeAttachment();if(!a)return this.closeSocket(ws,1008);
  if(typeof message!=='string'||message.length>MAX_RESPONSE||new TextEncoder().encode(message).length>MAX_RESPONSE)return this.closeSocket(ws,1009);
  if(!a.authorized){
    let packet;try{packet=JSON.parse(message);}catch{return this.closeSocket(ws,1008);}
    if(Date.now()>a.authDeadline||!isToken(packet?.token))return this.closeSocket(ws,1008);
    const digest=await hash(packet.token),config=await this.config();
    if(!this.active(config)||a.generation!==config.generation||!eq(digest,config.deviceHash))return this.closeSocket(ws,1008);
    if(packet.leaseV1!==true&&!(config.allowLegacyFixture&&this.env.ALLOW_LEGACY_FIXTURE==='1'))return this.closeSocket(ws,1008);
    if(ws.deserializeAttachment()?.authorized)return this.closeSocket(ws,1008);
    if(this.ctx.getWebSockets().some(other=>other!==ws&&open(other)&&other.deserializeAttachment()?.authorized))return this.closeSocket(ws,1008);
    clearTimeout(this.authTimers.get(ws));this.authTimers.delete(ws);
    ws.serializeAttachment({...a,authorized:true,leaseV1:packet.leaseV1===true});
    // Reserved control frame, also a valid notification for upstream FrontendMCP.
    ws.send('000'+JSON.stringify({jsonrpc:'2.0',method:'notifications/relay_ready'}));return;
  }
  const p=this.pending;
  if(!p||p.socket!==ws||message.slice(0,3)!==p.id)return;
  if(p.kind==='probe'){
   let ack;try{ack=JSON.parse(message.slice(6));}catch{return;}
   if(message.slice(3,6)==='200'&&ack?.nonce===p.nonce)this.finish(true);
   return;
  }
  if(message.slice(3,6)!=='200'){this.finish(null);return;}
  let response;try{response=JSON.parse(message.slice(6));}catch{this.finish(null);return;}
  if(!response||Array.isArray(response)||response.jsonrpc!=='2.0'||response.id!==p.rpcId||(!Object.hasOwn(response,'result')&&!Object.hasOwn(response,'error'))){this.finish(null);return;}
  this.finish(response);
 }
 webSocketClose(ws){clearTimeout(this.authTimers.get(ws));this.authTimers.delete(ws);if(this.pending?.socket===ws)this.finish(null);this.closeSocket(ws);}
 webSocketError(ws){this.webSocketClose(ws);}
}
