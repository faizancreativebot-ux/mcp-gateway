import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { authenticate, issueToken, loadKeys, adminAuthorized } from "../src/identity.js";
import { Approvals } from "../src/approvals.js";
import { compilePolicy, decide } from "../src/policy.js";
const keys=()=>{const pair=generateKeyPairSync("ed25519");return {pub:pair.publicKey.export({type:"spki",format:"pem"}).toString(),priv:pair.privateKey.export({type:"pkcs8",format:"pem"}).toString()}};
test("signed identity is bound to key, audience and expiry",()=>{
  const a=keys(),b=keys(), trusted=loadKeys({alice:a.pub,bob:b.pub});
  const token=issueToken(a.priv,"alice","gateway",60,100);
  assert.equal(authenticate("Bearer "+token,trusted,"gateway",101)?.sub,"alice");
  assert.equal(authenticate("Bearer "+token,trusted,"other",101),undefined);
  assert.equal(authenticate("Bearer "+token,trusted,"gateway",160),undefined);
  assert.equal(authenticate("Bearer "+issueToken(a.priv,"bob","gateway",60,100),trusted,"gateway",101),undefined);
  assert.equal(authenticate("Bearer "+token.slice(0,-1)+"!",trusted,"gateway",101),undefined);
  assert.equal(adminAuthorized("Bearer secret","secret"),true);
  assert.equal(adminAuthorized("Bearer wrong","secret"),false);
});
test("one approval releases one original request only",async()=>{
  const a=new Approvals(1000), c=new AbortController();
  const result=a.request("alice","write",{x:1},c.signal);
  const item=a.list()[0]!;
  assert.equal(a.decide(item.id,true),true);
  assert.equal(a.decide(item.id,true),false);
  assert.equal(await result,true);
  const denied=a.request("alice","write",{x:2},c.signal);
  assert.equal(a.decide(a.list()[0]!.id,false),true);
  assert.equal(await denied,false);
  const cancelled=a.request("alice","write",{x:3},c.signal); c.abort();
  assert.equal(await cancelled,false);
  const timed=new Approvals(5);
  assert.equal(await timed.request("alice","write",{},new AbortController().signal),false);
  a.close();
});
test("review is not allow; argument checks run before review",async()=>{
  const policy=await compilePolicy({version:1,principals:{alice:{tools:{write:{effect:"review",arguments:{type:"object",properties:{x:{type:"string"}},required:["x"],additionalProperties:false}}}}}});
  assert.deepEqual(await decide(policy,"alice","write",{x:"ok"}),{allowed:false,reason:"approval_required"});
  assert.deepEqual(await decide(policy,"alice","write",{x:1}),{allowed:false,reason:"arguments_out_of_scope"});
});
