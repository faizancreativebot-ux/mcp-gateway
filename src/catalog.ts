import { createHash } from "node:crypto";
import type { Client, Tool } from "@modelcontextprotocol/client";

export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  const obj=v as Record<string,unknown>;
  return "{" + Object.keys(obj).sort().filter(k=>obj[k]!==undefined).map(k=>JSON.stringify(k)+":"+canonical(obj[k])).join(",") + "}";
}
export function fingerprint(t: Tool):string { return createHash("sha256").update(canonical(t)).digest("hex"); }
type Route={client:Client;original:Tool;exposed:Tool;hash:string;source:string};
export class Catalog {
  private routes=new Map<string,Route>();
  private blocked=new Set<string>();
  add(client:Client,tools:Tool[],namespace?:string){
    if(namespace!==undefined&&!/^[a-z][a-z0-9]{0,23}$/.test(namespace))throw Error("Invalid namespace");
    for(const t of tools){
      const name=namespace===undefined?t.name:namespace+"__"+t.name;
      if(!/^[A-Za-z0-9_.-]{1,128}$/.test(name)||this.routes.has(name))throw Error("Invalid or duplicate tool name");
      const original=structuredClone(t);
      this.routes.set(name,{client,original,exposed:{...structuredClone(t),name},hash:fingerprint(original),source:namespace??"default"});
    }
  }
  list(){return [...this.routes.values()].map(r=>structuredClone(r.exposed))}
  status(){return [...this.routes.entries()].map(([name,r])=>({name,source:r.source,fingerprint:r.hash,blocked:this.blocked.has(name)}))}
  has(name:string){return this.routes.has(name)}
  get(name:string){return this.routes.get(name)?.exposed}
  async verify(name:string,signal:AbortSignal){
    const r=this.routes.get(name);
    if(!r||this.blocked.has(name)||signal.aborted)return false;
    try{
      const {tools}=await r.client.listTools(undefined,{cacheMode:"refresh",timeout:5000,signal});
      const matches=tools.filter(t=>t.name===r.original.name);
      if(matches.length!==1||fingerprint(matches[0]!)!==r.hash){this.blocked.add(name);return false}
      return !signal.aborted&&!this.blocked.has(name);
    }catch{return false}
  }
  async call(name:string,args:Record<string,unknown>,signal:AbortSignal){
    const r=this.routes.get(name);
    if(!r||this.blocked.has(name)||signal.aborted)throw Error("Route unavailable");
    return r.client.callTool({name:r.original.name,arguments:args},{signal,timeout:30000,toolDefinition:r.original});
  }
}
