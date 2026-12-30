import { createHmac, timingSafeEqual } from "node:crypto";
import { openSync, closeSync, fstatSync, readFileSync, appendFileSync, fsyncSync } from "node:fs";
import { exclusive } from "./local-file.js";
import type { AuditEvent } from "./authorization.js";
const MAX=64*1024*1024,ZERO="0".repeat(64);
type Entry={seq:number;previous:string;event:AuditEvent;mac:string};
function validEvent(v:unknown):v is AuditEvent{
  if(!v||typeof v!=="object"||Array.isArray(v))return false;
  const x=v as Record<string,unknown>;
  return Object.keys(x).length===6&&["tool_decision","control_change"].includes(String(x.type))&&["timestamp","principal","tool","decision","reason"].every(k=>typeof x[k]==="string");
}
export class Journal {
  private fd:number;private unlock:()=>void;private head=ZERO;private seq=0;private bytes=0;private failure=false;private closed=false;
  private recent:AuditEvent[]=[];private key:Buffer;
  constructor(path:string,key:string,checkpoint?:{records:number;head:string}){
    if(checkpoint&&(!Number.isSafeInteger(checkpoint.records)||checkpoint.records<0||!(/^[a-f0-9]{64}$/.test(checkpoint.head))||(checkpoint.records===0&&checkpoint.head!==ZERO)))throw Error("Invalid external checkpoint");
    let matched=!checkpoint||checkpoint.records===0;
    if(!/^[A-Za-z0-9_-]{43}$/.test(key)||Buffer.from(key,"base64url").length!==32)throw Error("Audit key must encode 32 bytes");
    this.key=Buffer.from(key,"base64url");this.unlock=exclusive(path);
    let fd:number|undefined;
    try{
      fd=openSync(path,"a+",0o600);this.fd=fd;
      const st=fstatSync(fd);if(!st.isFile()||st.size>MAX)throw Error("Invalid journal");this.bytes=st.size;
      const raw=readFileSync(fd,"utf8");if(raw&&!raw.endsWith("\n"))throw Error("Incomplete audit record");
      for(const line of raw.split("\n").slice(0,-1)){
        const row=JSON.parse(line) as Entry;
        if(row.seq!==this.seq+1||row.previous!==this.head||!validEvent(row.event)||!(/^[a-f0-9]{64}$/.test(row.mac)))throw Error("Invalid audit chain");
        const expected=this.sign(row.seq,row.previous,row.event);
        if(!timingSafeEqual(Buffer.from(row.mac,"hex"),Buffer.from(expected,"hex")))throw Error("Audit integrity check failed");
        this.head=row.mac;this.seq=row.seq;this.remember(row.event);
        if(checkpoint&&this.seq===checkpoint.records)matched=this.head===checkpoint.head;
      }
      if(!matched)throw Error("Audit chain does not contain trusted external checkpoint");
    }catch(e){if(fd!==undefined)closeSync(fd);this.unlock();throw e}
  }
  private sign(seq:number,previous:string,event:AuditEvent){return createHmac("sha256",this.key).update(JSON.stringify({seq,previous,event})).digest("hex")}
  private remember(e:AuditEvent){this.recent.push({...e});if(this.recent.length>500)this.recent.shift()}
  append(event:AuditEvent){
    if(this.failure||this.closed)throw Error("Audit journal unavailable");
    try{
      const seq=this.seq+1,previous=this.head,mac=this.sign(seq,previous,event);
      const line=JSON.stringify({seq,previous,event,mac})+"\n",bytes=Buffer.byteLength(line);
      if(this.bytes+bytes>MAX)throw Error("Journal capacity reached");
      appendFileSync(this.fd,line,"utf8");fsyncSync(this.fd);this.bytes+=bytes;this.seq=seq;this.head=mac;this.remember(event);
    }catch(e){this.failure=true;throw e}
  }
  list(){return this.recent.map(x=>({...x}))}
  status(){return {persistent:true,records:this.seq,head:this.head,healthy:!this.failure&&!this.closed}}
  close(){if(!this.closed){this.closed=true;try{closeSync(this.fd)}finally{this.unlock()}}}
}
