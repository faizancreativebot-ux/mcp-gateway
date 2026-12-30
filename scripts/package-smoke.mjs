import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2] ?? "");
const { issueToken } = await import(pathToFileURL(join(root,"dist/src/identity.js")).href);
const dir = await mkdtemp(join(tmpdir(),"gateway-package-"));
const admin = randomBytes(32).toString("base64url");
const keys = generateKeyPairSync("ed25519");
const pub = keys.publicKey.export({type:"spki",format:"pem"}).toString();
const priv = keys.privateKey.export({type:"pkcs8",format:"pem"}).toString();
const policy = join(dir,"policy.json"), log = join(dir,"calls.log"), config = join(dir,"service.json");
await writeFile(policy,JSON.stringify({version:1,principals:{smoke:{tools:{read_file:"allow",write_file:"review"}}}}));
await writeFile(config,JSON.stringify({policy,audience:"package-smoke",identities:{smoke:pub},upstream:{command:process.execPath,args:[resolve("dist/test/fixtures/recording-upstream.js"),log]},port:0}));
let client, proc;
try {
  proc = spawn(process.execPath,[join(root,"dist/src/service-cli.js"),config],{env:{...process.env,MCP_GATEWAY_ADMIN_TOKEN:admin},stdio:["ignore","ignore","pipe"]});
  let output="";
  proc.stderr.on("data",chunk=>{output+=String(chunk)});
  const until=Date.now()+15000; let url;
  while(Date.now()<until){url=output.match(/Gateway and dashboard: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];if(url)break;if(proc.exitCode!==null)throw Error("Installed service failed: "+output);await delay(50)}
  assert.ok(url,"installed service did not start");
  const headers={Authorization:"Bearer "+admin};
  assert.equal((await fetch(url+"/")).status,200);
  assert.equal((await fetch(url+"/admin/state")).status,401);
  client=new Client({name:"package-smoke",version:"1"});
  await client.connect(new StreamableHTTPClientTransport(new URL(url+"/mcp"),{requestInit:{headers:{Authorization:"Bearer "+issueToken(priv,"smoke","package-smoke")}}}));
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),["read_file","write_file"]);
  assert.notEqual((await client.callTool({name:"read_file",arguments:{path:"/fixture"}})).isError,true);
  const pending=client.callTool({name:"write_file",arguments:{path:"/fixture",content:"approve"}});
  let item;
  for(let i=0;i<100;i++){const s=await (await fetch(url+"/admin/state",{headers})).json();item=s.pending[0];if(item)break;await delay(50)}
  assert.ok(item);assert.ok(!(await readFile(log,"utf8")).includes("write_file"));
  assert.equal((await fetch(url+"/admin/decision",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({id:item.id,allow:true})})).status,200);
  assert.notEqual((await pending).isError,true);
  assert.equal((await client.callTool({name:"delete_file",arguments:{path:"/fixture"}})).isError,true);
  assert.equal((await readFile(log,"utf8")).trim().split("\n").length,2);
  console.log("Installed package identity, policy, approval, and upstream dispatch passed");
} finally {
  await client?.close().catch(()=>undefined);
  if(proc&&proc.exitCode===null){proc.kill("SIGTERM");await Promise.race([new Promise(r=>proc.once("exit",r)),delay(3000)]);if(proc.exitCode===null)proc.kill("SIGKILL")}
  await rm(dir,{recursive:true,force:true});
}
