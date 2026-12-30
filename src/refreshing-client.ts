import { readFile } from "node:fs/promises";
import { issueToken } from "./identity.js";
export function refreshingFetch(endpoint:string,keyFile:string,principal:string,audience:string,base:typeof fetch=fetch):typeof fetch{
  const target=new URL(endpoint);
  if(target.username||target.password||target.hash||target.search||(target.protocol!=="https:"&&!(target.protocol==="http:"&&target.hostname==="127.0.0.1")))throw Error("Expected fixed HTTPS or loopback endpoint");
  let token="",expires=0;
  return async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    if(url.href!==target.href)throw Error("Unexpected MCP destination");
    const now=Math.floor(Date.now()/1000);
    if(!token||expires-now<60){token=issueToken(await readFile(keyFile,"utf8"),principal,audience,300,now);expires=now+300}
    const headers=new Headers(input instanceof Request?input.headers:undefined);
    if(init?.headers)new Headers(init.headers).forEach((v,k)=>headers.set(k,v));
    headers.set("Authorization","Bearer "+token);
    return base(input,{...init,headers,redirect:"error"});
  }
}
