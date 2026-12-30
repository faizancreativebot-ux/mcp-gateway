import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,readFile,writeFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Journal } from "../src/journal.js";
const event={timestamp:"2026-01-01T00:00:00Z",type:"tool_decision" as const,principal:"test",tool:"read",decision:"allow",reason:"synthetic"};
test("trusted checkpoint rejects truncation and mismatched history but accepts an appended suffix",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"checkpoint-")),path=join(dir,"audit.jsonl"),key=randomBytes(32).toString("base64url");
 try{
  const j=new Journal(path,key);j.append(event);const saved=j.status();j.append(event);const later=j.status();j.close();
  const next=new Journal(path,key,saved);assert.equal(next.status().records,2);next.close();
  assert.throws(()=>new Journal(path,key,{records:1,head:"a".repeat(64)}));
  const first=(await readFile(path,"utf8")).split("\n")[0]!;
  await writeFile(path,first+"\n");
  assert.throws(()=>new Journal(path,key,later));
  const prefix=new Journal(path,key,saved);prefix.close();
 }finally{await rm(dir,{recursive:true,force:true})}
});
