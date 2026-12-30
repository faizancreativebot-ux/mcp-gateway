import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { authenticate, issueToken, loadKeys, adminAuthorized } from "../src/identity.js";
import { Approvals } from "../src/approvals.js";
import { compilePolicy, decide } from "../src/policy.js";
import { dashboard } from "../src/dashboard.js";

const keypair = () => { const p = generateKeyPairSync("ed25519"); return { pub:p.publicKey.export({type:"spki",format:"pem"}).toString(), priv:p.privateKey.export({type:"pkcs8",format:"pem"}).toString() }; };

test("untrusted identity, future issued token, and excessive lifetime fail closed", () => {
  const a=keypair(),b=keypair(), trusted=loadKeys({alice:a.pub});
  assert.equal(authenticate("Bearer "+issueToken(b.priv,"alice","gw",60,100),trusted,"gw",101),undefined);
  assert.equal(authenticate("Bearer "+issueToken(a.priv,"alice","gw",60,101),trusted,"gw",100),undefined);
  assert.throws(()=>issueToken(a.priv,"alice","gw",301,100));
  assert.equal(authenticate("Bearer "+issueToken(a.priv,"bob","gw",60,100),trusted,"gw",101),undefined);
});
test("altered signed payload and malformed bearer fail closed",()=>{
  const a=keypair(), trusted=loadKeys({alice:a.pub});
  const parts=issueToken(a.priv,"alice","gw",60,100).split(".");
  const body=JSON.parse(Buffer.from(parts[1]!,"base64url").toString("utf8"));
  body.exp=199;
  parts[1]=Buffer.from(JSON.stringify(body)).toString("base64url");
  assert.equal(authenticate("Bearer "+parts.join("."),trusted,"gw",101),undefined);
  for(const h of [undefined,"","Bearer ","Basic test","Bearer "+"a".repeat(8193)]) assert.equal(authenticate(h,trusted,"gw",101),undefined);
});
test("agent token is not the administrator secret",()=>{
  const a=keypair(), token=issueToken(a.priv,"alice","gw");
  assert.equal(adminAuthorized("Bearer "+token,"separate-administrator-secret"),false);
  assert.equal(adminAuthorized(undefined,"separate-administrator-secret"),false);
});
test("exact tool and principal matching prevents implicit grants",async()=>{
  const policy=await compilePolicy({version:1,principals:{alice:{tools:{read_file:"allow",write_file:"deny"}},bob:{tools:{write_file:"allow"}}}});
  for(const tool of ["READ_FILE","read_file ","read_file.extra","constructor","__proto__","write_file"]) assert.equal((await decide(policy,"alice",tool,{})).allowed,false);
  assert.equal((await decide(policy,"ALICE","read_file",{})).allowed,false);
  assert.equal((await decide(policy,"bob","read_file",{})).allowed,false);
});
test("review constraints reject extra fields before approval",async()=>{
  const policy=await compilePolicy({version:1,principals:{alice:{tools:{write:{effect:"review",arguments:{type:"object",properties:{path:{const:"/demo/report.txt"}},required:["path"],additionalProperties:false}}}}}});
  for(const args of [{},{path:"/private/key"},{path:"/demo/report.txt",admin:true},null,[]]) assert.equal((await decide(policy,"alice","write",args)).allowed,false);
  assert.equal((await decide(policy,"alice","write",{path:"/demo/report.txt",admin:true})).reason,"arguments_out_of_scope");
  assert.equal((await decide(policy,"alice","write",{path:"/demo/report.txt"})).reason,"approval_required");
});
test("approval queue capacity and shutdown fail closed",async()=>{
  const store=new Approvals(1000,1);
  const pending=store.request("alice","write",{id:1},new AbortController().signal);
  assert.equal(await store.request("bob","write",{id:2},new AbortController().signal),false);
  store.close();
  assert.equal(await pending,false);
  assert.equal(store.list().length,0);
  assert.equal(await store.request("alice","write",{},new AbortController().signal),false);
});
test("approval snapshots cannot be modified through queue view",async()=>{
  const store=new Approvals(1000);
  const args={path:"/approved",nested:{value:1}};
  const pending=store.request("alice","write",args,new AbortController().signal);
  args.path="/changed";
  const view=store.list()[0]!;
  (view.arguments as typeof args).nested.value=99;
  assert.deepEqual(store.list()[0]!.arguments,{path:"/approved",nested:{value:1}});
  store.close();assert.equal(await pending,false);
});
test("approval for one request does not approve another",async()=>{
  const store=new Approvals(1000);
  const a=store.request("alice","write",{value:1},new AbortController().signal);
  const b=store.request("bob","write",{value:2},new AbortController().signal);
  const id=store.list()[0]!.id;
  assert.equal(store.decide(id,true),true);assert.equal(await a,true);
  assert.equal(store.list().length,1);assert.equal(store.decide(id,true),false);
  store.close();assert.equal(await b,false);
});
test("invalid policy fields are rejected",async()=>{
  for(const value of [{version:2,principals:{}},{version:1,principals:{alice:{tools:{x:"approve"}}}},{version:1,principals:{alice:{tools:{x:{effect:"allow",unexpected:true}}}}}]) await assert.rejects(()=>compilePolicy(value));
});
test("dashboard has no HTML injection or persistent browser token sink",()=>{
  const {js}=dashboard();
  for(const forbidden of ["innerHTML","outerHTML","insertAdjacentHTML","localStorage","sessionStorage","document.cookie"]) assert.equal(js.includes(forbidden),false);
});
