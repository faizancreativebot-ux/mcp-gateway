import { existsSync,readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { compilePolicy,type CompiledPolicy } from "./policy.js";
import { loadKeys } from "./identity.js";
import { canonical } from "./catalog.js";
import { atomicJson,exclusive } from "./local-file.js";
type Stored={version:1;audience:string;revision:number;policy:unknown;identities:Record<string,string>};
type Snapshot={raw:Stored;policy:CompiledPolicy;keys:ReturnType<typeof loadKeys>;controller:AbortController};
async function prepare(raw:Stored):Promise<Snapshot>{
  if(raw.version!==1||!Number.isSafeInteger(raw.revision)||raw.revision<1||typeof raw.audience!=="string"||!raw.audience||!raw.identities||typeof raw.identities!=="object"||Array.isArray(raw.identities))throw Error("Invalid control state");
  const policy=await compilePolicy(raw.policy),keys=loadKeys(raw.identities,true),seen=new Set<string>();
  for(const [id,key] of keys){
    if(!policy.principals.has(id))throw Error("Identity has no policy");
    const fp=createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex");
    if(seen.has(fp))throw Error("Public key shared by multiple principals");seen.add(fp);
  }
  return {raw:structuredClone(raw),policy,keys,controller:new AbortController()};
}
function rules(raw:unknown){
  const p=(raw as {principals:Record<string,{tools:Record<string,unknown>}>}).principals;
  return new Map(Object.entries(p).flatMap(([principal,item])=>Object.entries(item.tools).map(([tool,rule])=>[JSON.stringify([principal,tool]),rule] as const)));
}
export function policyImpact(before:Stored,after:Stored){
  const a=rules(before.policy),b=rules(after.policy),changes=[];
  for(const key of new Set([...a.keys(),...b.keys()])){
    if(canonical(a.get(key))===canonical(b.get(key)))continue;
    const [principal,tool]=JSON.parse(key) as [string,string];
    changes.push({principal,tool,before:a.get(key)??null,after:b.get(key)??null});
  }
  const identities=[];
  for(const id of new Set([...Object.keys(before.identities),...Object.keys(after.identities)])){
    const old=Object.hasOwn(before.identities,id)?before.identities[id]:undefined,next=Object.hasOwn(after.identities,id)?after.identities[id]:undefined;
    if(old!==next)identities.push({principal:id,change:old===undefined?"added":next===undefined?"revoked":"replaced"});
  }
  return {rules:changes,identities};
}
export class Control {
  private updating=false;private closed=false;
  private constructor(private active:Snapshot,private path:string|undefined,private unlock:()=>void){}
  static async open(audience:string,policy:unknown,identities:Record<string,string>,path?:string){
    const unlock=path?exclusive(path):()=>{};
    try{
      const exists=path!==undefined&&existsSync(path);
      const raw:Stored=exists?JSON.parse(readFileSync(path!,"utf8")) as Stored:{version:1,audience,revision:1,policy,identities};
      if(raw.audience!==audience)throw Error("Control state audience mismatch");
      if(!exists&&Object.keys(raw.identities).length===0)throw Error("At least one starting identity required");
      const active=await prepare(raw);
      if(path&&!exists)atomicJson(path,raw);
      return new Control(active,path,unlock);
    }catch(e){unlock();throw e}
  }
  snapshot(){return this.active}
  view(){return {...structuredClone(this.active.raw),editable:!!this.path}}
  async preview(policy:unknown,identities:Record<string,string>){
    const before=this.active.raw,next=await prepare({...before,revision:before.revision+1,policy,identities});
    return {revision:before.revision,...policyImpact(before,next.raw)};
  }
  async commit(expected:number,policy:unknown,identities:Record<string,string>,beforeCommit:(revision:number)=>void){
    if(!this.path||this.closed)throw Error("Control editing disabled");
    if(this.updating||expected!==this.active.raw.revision)throw Error("Revision conflict");
    this.updating=true;
    try{
      const current=this.active,next=await prepare({...current.raw,revision:expected+1,policy,identities});
      if(this.closed||current!==this.active)throw Error("Revision conflict");
      beforeCommit(next.raw.revision);atomicJson(this.path,next.raw);this.active=next;current.controller.abort();
      return this.view();
    }finally{this.updating=false}
  }
  close(){if(!this.closed){this.closed=true;this.active.controller.abort();this.unlock()}}
}
