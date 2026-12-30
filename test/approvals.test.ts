import test from "node:test";
import assert from "node:assert/strict";
import { Approvals } from "../src/approvals.js";
import { normalizeFingerprint, equalSecret, authenticatedPeer } from "../src/identity.js";
import { compilePolicy, decide } from "../src/policy.js";
import type { TLSSocket } from "node:tls";
test("approval resolves exactly one live request and cannot be replayed", async () => {
  const store=new Approvals();
  const a=store.request("agent","write",{path:"a"},new AbortController().signal);
  const b=store.request("agent","write",{path:"b"},new AbortController().signal);
  const [first,second]=store.list();
  assert.ok(first&&second);
  assert.equal(store.decide(first.id,true),true);
  assert.equal(await a,true);
  assert.equal(store.decide(first.id,true),false);
  assert.equal(store.decide(second.id,false),true);
  assert.equal(await b,false);
});
test("cancellation, timeout and capacity deny",async()=>{
  const store=new Approvals(30,1);
  const controller=new AbortController();
  const pending=store.request("a","write",{},controller.signal);
  assert.equal(await store.request("a","write",{},new AbortController().signal),false);
  controller.abort();
  assert.equal(await pending,false);
  assert.equal(await store.request("a","write",{},new AbortController().signal),false);
});
test("review rule validates arguments before asking for approval",async()=>{
  const policy=await compilePolicy({version:1,principals:{a:{tools:{write:{effect:"review",arguments:{type:"object",properties:{path:{const:"approved"}},required:["path"],additionalProperties:false}}}}}});
  assert.equal((await decide(policy,"a","write",{path:"approved"})).reason,"approval_required");
  assert.equal((await decide(policy,"a","write",{path:"other"})).reason,"arguments_out_of_scope");
});
test("certificate identity requires trusted TLS and exact fingerprint",()=>{
  const fp="ab".repeat(32);
  assert.equal(normalizeFingerprint(fp.toUpperCase()),fp);
  assert.equal(equalSecret("x","y"),false);
  assert.throws(()=>normalizeFingerprint("abc"));
  const socket=(authorized:boolean,fingerprint256:string)=>({authorized,getPeerCertificate:()=>({fingerprint256})} as unknown as TLSSocket);
  assert.equal(authenticatedPeer(socket(true,fp),fp),true);
  assert.equal(authenticatedPeer(socket(false,fp),fp),false);
  assert.equal(authenticatedPeer(socket(true,"cd".repeat(32)),fp),false);
});
