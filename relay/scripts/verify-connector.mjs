// HTTPS interoperability preflight, not evidence of a real Claude account.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {validId,isToken} from '../src/security.mjs';
async function main(){
 if(!process.argv.includes('--fixture-only'))throw Error('explicit synthetic fixture required');
 const url=new URL(process.env.MCP_VERIFY_URL),token=process.env.MCP_VERIFY_TOKEN;
 const parts=url.pathname.split('/');
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||parts.length!==3||parts[1]!=='mcp'||!validId(parts[2])||!isToken(token))throw Error('invalid profile');
 const client=new Client({name:'mcptunnelkit-connector-check',version:'1.0.0'});
 client.onerror=()=>{};
 const transport=new StreamableHTTPClientTransport(url,{
  requestInit:{headers:{Authorization:'Bearer '+token}},
  reconnectionOptions:{maxRetries:0,initialReconnectionDelay:100,maxReconnectionDelay:100,reconnectionDelayGrowFactor:1}
 });
 try{
  await client.connect(transport,{timeout:15000});
  const tools=(await client.listTools({}, {timeout:15000})).tools;
  if(tools.length!==1||tools[0].name!=='get_state'||!tools[0].description?.includes('synthetic MCPTunnelKit test counter'))throw Error('synthetic fixture required');
  const counters=[];
  for(let i=0;i<3;i++){
   const r=await client.callTool({name:'get_state',arguments:{}},undefined,{timeout:15000});
   const match=r.content?.length===1&&r.content[0]?.type==='text'&&/^MCPTunnelKit synthetic fixture call (\d+)$/.exec(r.content[0].text);
   if(r.isError||!match)throw Error('invalid fixture result');
   counters.push(Number(match[1]));
  }
  if(counters[1]!==counters[0]+1||counters[2]!==counters[1]+1)throw Error('nonconsecutive counters');
  console.log('PASS: HTTPS Bearer MCP initialize, tools/list and 3 fresh fixture calls. Not a Claude subscription test.');
 }finally{await client.close();}
}
main().catch(()=>{console.error('FAIL: check HTTPS URL, connector credential, fixture availability and MCP compatibility. No result or token logged.');process.exitCode=1;});
