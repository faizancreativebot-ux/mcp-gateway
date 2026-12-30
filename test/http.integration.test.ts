import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { startService } from "../src/service.js";
import { issueToken } from "../src/identity.js";
const fixture=fileURLToPath(new URL("./fixtures/recording-upstream.js",import.meta.url));
const keys=()=>{const p=generateKeyPairSync("ed25519");return {pub:p.publicKey.export({type:"spki",format:"pem"}).toString(),priv:p.privateKey.export({type:"pkcs8",format:"pem"}).toString()}};
const admin=randomBytes(32).toString("base64url");
const clientFor=async(url:string,token:string)=>{
  const c=new Client({name:"integration-test",version:"1.0.0"});
  try{await c.connect(new StreamableHTTPClientTransport(new URL(url+"/mcp"),{requestInit:{headers:{Authorization:"Bearer "+token}}}));return c}
  catch(e){await c.close().catch(()=>undefined);throw e}
};
async function pending(url:string){
  for(let i=0;i<100;i++){
    const r=await fetch(url+"/admin/state",{headers:{Authorization:"Bearer "+admin}});
    assert.equal(r.status,200);
    const s=await r.json() as {pending:{id:string;principal:string;tool:string;arguments:unknown}[]};
    if(s.pending[0])return s.pending[0];
    await delay(50);
  }
  throw new Error("No pending approval");
}
const decide=(url:string,id:string,allow:boolean)=>fetch(url+"/admin/decision",{method:"POST",headers:{Authorization:"Bearer "+admin,"Content-Type":"application/json"},body:JSON.stringify({id,allow})});
test("HTTP identity, dashboard, approval and remote upstream work together", {timeout:60000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),"mcp-http-"));
  const policy=join(dir,"policy.json"), log=join(dir,"executions.jsonl");
  const a=keys(), b=keys();
  const upstreamToken=issueToken(a.priv,"bridge","upstream");
  const envName="MCP_GATEWAY_SYNTHETIC_TEST_TOKEN";
  const prior=process.env[envName];process.env[envName]=upstreamToken;
  let first:Awaited<ReturnType<typeof startService>>|undefined, second:Awaited<ReturnType<typeof startService>>|undefined, client:Client|undefined;
  try{
    await writeFile(policy,JSON.stringify({version:1,principals:{bridge:{tools:{read_file:"allow",write_file:"allow"}},alice:{tools:{read_file:"allow",write_file:"review"}}}}));
    first=await startService({policy,audience:"upstream",identities:{bridge:a.pub},upstream:{command:process.execPath,args:[fixture,log]},port:0},admin);
    second=await startService({policy,audience:"outer",identities:{alice:b.pub},upstream:{url:first.url+"/mcp",tokenEnv:envName},port:0},admin,true);
    const url=second.url, token=issueToken(b.priv,"alice","outer");
    assert.equal((await fetch(url+"/")).status,200);
    assert.match(await (await fetch(url+"/")).text(),/Execution control/);
    assert.equal((await fetch(url+"/admin/state",{headers:{Authorization:"Bearer "+token}})).status,401);
    const forged=await fetch(url+"/mcp",{method:"POST",headers:{Authorization:"Bearer "+issueToken(a.priv,"alice","outer"),"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})});
    assert.equal(forged.status,401);
    client=await clientFor(url,token);
    assert.deepEqual((await client.listTools()).tools.map(x=>x.name).sort(),["read_file","write_file"]);
    assert.notEqual((await client.callTool({name:"read_file",arguments:{path:"/fixture"}})).isError,true);
    const call=client.callTool({name:"write_file",arguments:{path:"/fixture",content:"approved"}});
    const item=await pending(url);
    assert.equal(item.principal,"alice");assert.equal(item.tool,"write_file");assert.deepEqual(item.arguments,{path:"/fixture",content:"approved"});
    assert.equal((await readFile(log,"utf8")).includes("write_file"),false);
    assert.equal((await decide(url,item.id,true)).status,200);
    assert.equal((await decide(url,item.id,true)).status,409);
    assert.notEqual((await call).isError,true);
    const reject=client.callTool({name:"write_file",arguments:{path:"/fixture",content:"denied"}});
    const denied=await pending(url);assert.equal((await decide(url,denied.id,false)).status,200);
    assert.equal((await reject).isError,true);
    const executions=(await readFile(log,"utf8")).trim().split("\n").map(x=>JSON.parse(x));
    assert.deepEqual(executions.map(x=>x.name),["read_file","write_file"]);
    assert.equal(executions[1].arguments.content,"approved");
    const state=await (await fetch(url+"/admin/state",{headers:{Authorization:"Bearer "+admin}})).json();
    assert.ok(JSON.stringify(state).includes("human_approved"));
    assert.ok(!JSON.stringify(state).includes('"content":"approved"'));
  }finally{
    await client?.close().catch(()=>undefined);await second?.close().catch(()=>undefined);await first?.close().catch(()=>undefined);
    if(prior===undefined)delete process.env[envName];else process.env[envName]=prior;
    await rm(dir,{recursive:true,force:true});
  }
});
