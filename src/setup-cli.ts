#!/usr/bin/env node
import { mkdir,writeFile } from "node:fs/promises";
import { resolve,join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyPairSync,randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
async function main(){
  let dir=process.argv[2];
  if(dir==="--help"){console.log("Usage: mcp-gateway-init [new-directory]");return}
  if(!dir){
    if(!process.stdin.isTTY)throw Error("Specify a new directory");
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try{dir=(await rl.question("New demo directory [gateway-demo]: ")).trim()||"gateway-demo"}finally{rl.close()}
  }
  const root=resolve(dir),key=generateKeyPairSync("ed25519");
  await mkdir(root,{mode:0o700});
  const put=(name:string,value:string)=>writeFile(join(root,name),value,{mode:0o600,flag:"wx"});
  const pub=key.publicKey.export({type:"spki",format:"pem"}).toString();
  await put("agent-private.pem",key.privateKey.export({type:"pkcs8",format:"pem"}).toString());
  await put("agent-public.pem",pub);
  await put("admin-token.txt",randomBytes(32).toString("base64url"));
  await put("audit-key.txt",randomBytes(32).toString("base64url"));
  await put(".gitignore","*\n");
  await put("policy.json",JSON.stringify({version:1,principals:{demo:{tools:{read_note:"allow",write_note:"review",delete_note:"deny"}}}},null,2));
  await put("service.json",JSON.stringify({policy:join(root,"policy.json"),audience:"gateway-demo",identities:{demo:pub},upstream:{command:process.execPath,args:[fileURLToPath(new URL("./demo-upstream.js",import.meta.url))]},stateFile:join(root,"control.json"),auditFile:join(root,"audit.jsonl"),port:8787},null,2));
  console.log("Synthetic demo prepared in "+root+"\nKeep this directory private. On Windows restrict access with ACLs. No existing directory is overwritten. See docs/onboarding.md.");
}
main().catch(()=>{console.error("Setup failed. Choose a new writable directory.");process.exitCode=1});
