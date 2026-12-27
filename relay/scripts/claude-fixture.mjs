// Disposable, synthetic device for real Claude subscription Connector testing.
// Not an AI model client; no actual Yoga2 data, no model key, no automatic replay.
import {pathToFileURL} from 'node:url';
import WS from 'ws';
import {createFrontendRelay} from '../client/frontend-relay.mjs';
import {isToken,safeOrigin,validId} from '../src/security.mjs';

export function createFixtureDispatcher(){
 let count=0;
 return async ({body})=>{
  const m=JSON.parse(body);
  if(m.method==='notifications/initialized')return {status:202,body:''};
  let result;
  if(m.method==='initialize')result={protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'MCPTunnelKit-fixture',version:'1.0.0'}};
  else if(m.method==='ping')result={};
  else if(m.method==='tools/list')result={tools:[{name:'get_state',description:'Read synthetic MCPTunnelKit test counter; no real Yoga2 data.',inputSchema:{type:'object',properties:{},additionalProperties:false}}]};
  else if(m.method==='tools/call'&&m.params?.name==='get_state'&&Object.keys(m.params.arguments??{}).length===0)
   result={content:[{type:'text',text:'MCPTunnelKit synthetic fixture call '+(++count)}]};
  else return {status:200,body:JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32602,message:'Fixture: unsupported method or parameters'}})};
  return {status:200,body:JSON.stringify({jsonrpc:'2.0',id:m.id,result})};
 };
}
export function fixtureProfile(env){
 const url=new URL(env.MCP_FIXTURE_WSS);
 const parts=url.pathname.split('/');
 if(url.protocol!=='wss:'||url.username||url.password||url.search||url.hash||parts.length!==4||parts[1]!=='mcp'||parts[2]!=='ws'||!validId(parts[3])||!isToken(env.MCP_FIXTURE_DEVICE_TOKEN)||!safeOrigin(env.MCP_FIXTURE_ORIGIN))
  throw Error('invalid fixture profile');
 return {websocketUrl:url.href,deviceToken:env.MCP_FIXTURE_DEVICE_TOKEN,origin:env.MCP_FIXTURE_ORIGIN};
}
async function run(){
 const profile=fixtureProfile(process.env);
 class FixtureSocket extends WS{constructor(url){super(url,{origin:profile.origin,handshakeTimeout:8000});}}
 let allowed=true;
 const client=createFrontendRelay({...profile,WebSocketImpl:FixtureSocket,authorized:()=>allowed,dispatcher:createFixtureDispatcher()});
 let timer;
 function stop(){allowed=false;clearInterval(timer);client.stop();}
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,stop);
 try{
  await client.start();
  process.stdout.write('Synthetic fixture connected; no real Yoga2 data. Stop with Ctrl-C.\n');
  timer=setInterval(()=>{if(client.status().phase!=='ready'){stop();process.stderr.write('Fixture disconnected; restart explicitly.\n');process.exitCode=1;}},500);
 }catch{stop();throw Error('fixture connection failed');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run().catch(()=>{process.stderr.write('Fixture failed: check HTTPS/WSS endpoint, provision, token and origin.\n');process.exitCode=1;});
