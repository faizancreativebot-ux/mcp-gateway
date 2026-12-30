import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,readFile,writeFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync,randomBytes } from "node:crypto";
import { Control } from "../src/control.js";
import { Journal } from "../src/journal.js";
import { Audit } from "../src/authorization.js";
import { Catalog } from "../src/catalog.js";
import { authenticate,issueToken } from "../src/identity.js";
import { refreshingFetch } from "../src/refreshing-client.js";
import type { Client,Tool } from "@modelcontextprotocol/client";
const pair=()=>{const k=generateKeyPairSync("ed25519");return{pub:k.publicKey.export({type:"spki",format:"pem"}).toString(),priv:k.privateKey.export({type:"pkcs8",format:"pem"}).toString()}};
const policy={version:1,principals:{alice:{tools:{read:"allow"}},bob:{tools:{read:"deny"}}}};
test("control preview is side effect free; commit revokes token, cancels snapshots and survives restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"control-")),file=join(dir,"state.json"),a=pair();
 let c:Control|undefined;
 try{
  c=await Control.open("gw",policy,{alice:a.pub},file);
  const old=c.snapshot(),token=issueToken(a.priv,"alice","gw");
  const impact=await c.preview(policy,{});assert.equal(impact.identities[0]?.change,"revoked");assert.equal(c.view().revision,1);
  assert.ok(authenticate("Bearer "+token,old.keys,"gw"));
  await c.commit(1,policy,{},()=>{});
  assert.equal(old.controller.signal.aborted,true);assert.equal(authenticate("Bearer "+token,c.snapshot().keys,"gw"),undefined);
  await assert.rejects(()=>c!.commit(1,policy,{alice:a.pub},()=>{}));
  c.close();c=await Control.open("gw",policy,{alice:a.pub},file);assert.equal(c.view().revision,2);assert.equal(c.snapshot().keys.size,0);
 }finally{c?.close();await rm(dir,{recursive:true,force:true})}
});
test("duplicate identity keys are rejected",async()=>{const a=pair();await assert.rejects(()=>Control.open("gw",policy,{alice:a.pub,bob:a.pub}))});
test("journal survives restart and detects altered record",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"journal-")),file=join(dir,"audit.jsonl"),key=randomBytes(32).toString("base64url");
 try{
  const j=new Journal(file,key);new Audit(j).write("alice","read","allow","test");j.close();
  const reopened=new Journal(file,key);assert.equal(reopened.status().records,1);assert.equal(reopened.list()[0]?.principal,"alice");reopened.close();
  await writeFile(file,(await readFile(file,"utf8")).replace('"alice"','"mallory"'));
  assert.throws(()=>new Journal(file,key));
 }finally{await rm(dir,{recursive:true,force:true})}
});
test("catalog routes namespaced tools and rejects changed definitions",async()=>{
 const t:Tool={name:"read",inputSchema:{type:"object"}};
 let current=structuredClone(t),called=0;
 const client={listTools:async()=>({tools:[current]}),callTool:async()=>{called++;return{content:[]}}} as unknown as Client;
 const c=new Catalog();c.add(client,[t],"one");c.add(client,[t],"two");
 const signal=new AbortController().signal;
 assert.equal(await c.verify("one__read",signal),true);await c.call("one__read",{},signal);assert.equal(called,1);
 current={...current,description:"changed"};assert.equal(await c.verify("one__read",signal),false);assert.equal(c.status()[0]?.blocked,true);
 await assert.rejects(()=>c.call("one__read",{},signal));assert.equal(called,1);
});
test("refreshing client signs requests and refuses unexpected destinations",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"refresh-")),a=pair(),file=join(dir,"key.pem"),url="http://127.0.0.1:8787/mcp";
 try{
  await writeFile(file,a.priv);let header="";
  const f=refreshingFetch(url,file,"alice","gw",async(_input,init)=>{header=new Headers(init?.headers).get("authorization")??"";assert.equal(init?.redirect,"error");return new Response("ok")});
  await f(url);assert.ok(header.startsWith("Bearer "));await assert.rejects(()=>f("https://example.invalid/mcp"));
 }finally{await rm(dir,{recursive:true,force:true})}
});
