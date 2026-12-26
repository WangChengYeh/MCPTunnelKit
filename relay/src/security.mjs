import {createRemoteJWKSet, jwtVerify} from 'jose';
export const MAX_REQUEST = 64 * 1024, MAX_RESPONSE = 256 * 1024;
export const validId = id => /^[a-f0-9-]{36}$/.test(id) && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id);
const enc = new TextEncoder();
export const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,'0')).join('');
export const hash = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value))), b=>b.toString(16).padStart(2,'0')).join('');
export function eq(a,b) {if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length) return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
export function bearer(request) {const v=request.headers.get('Authorization')||'';return /^Bearer [^\s,]{1,8192}$/.test(v)?v.slice(7):'';}
export const isToken = v => typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const safeOrigin = v => {try{const u=new URL(v);return u.origin===v&&(!u.username&&!u.password)&&(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(u.hostname)));}catch{return false;}};
export function publicOrigin(env) {const v=env.PUBLIC_ORIGIN;return safeOrigin(v)&&v.startsWith('https://')?v:null;}
export function oauthConfig(env) {try {const issuer=new URL(env.OAUTH_ISSUER),jwks=new URL(env.OAUTH_JWKS_URL);if(issuer.protocol!=='https:'||jwks.protocol!=='https:'||issuer.username||issuer.password||issuer.search||issuer.hash||jwks.username||jwks.password||jwks.hash||jwks.origin!==issuer.origin)return null;return {issuer:env.OAUTH_ISSUER,jwks};}catch{return null;}}
const jwksCache=new Map();
export async function authorizedOAuth(token,config,env,resource,keyResolver) {
 if(!token||!config.oauthSubject)return false;
 const o=oauthConfig(env);if(!o)return false;
 try {
  let keys=keyResolver||jwksCache.get(o.jwks.href);
  if(!keys){keys=createRemoteJWKSet(o.jwks,{timeoutDuration:3000});jwksCache.set(o.jwks.href,keys);}
  const {payload}=await jwtVerify(token,keys,{issuer:o.issuer,audience:resource,algorithms:['RS256','ES256'],requiredClaims:['exp','iat','sub']});
  return payload.sub===config.oauthSubject && typeof payload.scope==='string' && payload.scope.split(' ').includes('mcp:tools') && payload.exp-payload.iat<=3600;
 }catch{return false;}
}
export async function readText(request,max) {
 const declared=request.headers.get('Content-Length');if(declared && (!/^\d+$/.test(declared)||Number(declared)>max))throw Error('too_large');
 const reader=request.body?.getReader();if(!reader)return '';
 let bytes=0;const decoder=new TextDecoder('utf-8',{fatal:true});let text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max)throw Error('too_large');text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}
 catch(e){await reader.cancel().catch(()=>{});throw e;}
 finally{reader.releaseLock();}
}
export const json=(status,value,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
