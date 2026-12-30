import assert from "node:assert/strict";
import { mkdtemp,writeFile,readFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join,resolve } from "node:path";
import { generateKeyPairSync,randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import { Client,StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { startService } from "../dist/src/service.js";
import { issueToken } from "../dist/src/identity.js";
const dir=await mkdtemp(join(tmpdir(),"gateway-load-")),policy=join(dir,"policy.json"),auditFile=join(dir,"audit.jsonl"),log=join(dir,"upstream.log");
const key=generateKeyPairSync("ed25519"),pub=key.publicKey.export({type:"spki",format:"pem"}).toString(),priv=key.privateKey.export({type:"pkcs8",format:"pem"}).toString();
const prior=process.env.MCP_GATEWAY_AUDIT_KEY;process.env.MCP_GATEWAY_AUDIT_KEY=randomBytes(32).toString("base64url");
const secret=randomBytes(32).toString("base64url");
let svc;const clients=[];
try{
 await writeFile(policy,JSON.stringify({version:1,principals:{load:{tools:{read_file:"allow",write_file:"deny"}}}}));
 svc=await startService({policy,audience:"load-test",identities:{load:pub},upstream:{command:process.execPath,args:[resolve("dist/test/fixtures/recording-upstream.js"),log]},auditFile,port:0},secret);
 const token=issueToken(priv,"load","load-test");
 for(let i=0;i<8;i++){const c=new Client({name:"load-"+i,version:"1"});clients.push(c);await c.connect(new StreamableHTTPClientTransport(new URL(svc.url+"/mcp"),{requestInit:{headers:{Authorization:"Bearer "+token}}}));assert.deepEqual((await c.listTools()).tools.map(t=>t.name),["read_file"])}
 const samples=[],start=performance.now();
 await Promise.all(clients.map(async(c,i)=>{for(let j=0;j<20;j++){const t=performance.now(),allowed=j%2===0;const r=await c.callTool({name:allowed?"read_file":"write_file",arguments:{path:"/synthetic/"+i+"/"+j,...(allowed?{}:{content:"deny"})}});assert.equal(!!r.isError,!allowed);samples.push(performance.now()-t)}}));
 const elapsed=performance.now()-start;
 const rows=(await readFile(log,"utf8")).trim().split("\n").map(JSON.parse);
 assert.equal(rows.length,80);assert.ok(rows.every(r=>r.name==="read_file"));
 const state=await (await fetch(svc.url+"/admin/state",{headers:{Authorization:"Bearer "+secret}})).json();
 assert.equal(state.journal.records,240);assert.equal(state.journal.healthy,true);
 samples.sort((a,b)=>a-b);
 console.log(JSON.stringify({scope:"loopback HTTP SDK client, 8 concurrent workers, synthetic stdio upstream, tool integrity checks, synchronous persistent journal; no human approval",requests:samples.length,allowed:80,denied:80,elapsedMs:elapsed,requestsPerSecond:samples.length*1000/elapsed,p50Ms:samples[Math.floor(samples.length*.5)],p95Ms:samples[Math.floor(samples.length*.95)],journalRecords:state.journal.records}));
}finally{await Promise.allSettled(clients.map(c=>c.close()));await svc?.close();if(prior===undefined)delete process.env.MCP_GATEWAY_AUDIT_KEY;else process.env.MCP_GATEWAY_AUDIT_KEY=prior;await rm(dir,{recursive:true,force:true})}
