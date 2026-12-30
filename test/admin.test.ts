import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { Approvals } from "../src/approvals.js";
import { Audit,startAdmin } from "../src/admin.js";
test("dashboard authorization and approval API",async()=>{
  const probe=createServer();
  await new Promise<void>(resolve=>probe.listen(0,"127.0.0.1",()=>resolve()));
  const address=probe.address();assert.ok(address&&typeof address!=="string");
  const port=address.port;
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const approvals=new Approvals(),audit=new Audit(),token="a".repeat(40);
  const server=await startAdmin(port,token,approvals,audit);
  const base="http://127.0.0.1:"+port;
  try{
    assert.equal((await fetch(base+"/api/status")).status,401);
    const headers={Authorization:"Bearer "+token};
    assert.equal((await fetch(base+"/api/status",{headers:{...headers,Origin:"https://untrusted.invalid"}})).status,403);
    const pending=approvals.request("agent","write",{value:"example"},new AbortController().signal);
    const result=await fetch(base+"/api/status",{headers});
    assert.equal(result.status,200);
    const data=await result.json() as {pending:{id:string}[]};
    const id=data.pending[0]!.id;
    assert.equal((await fetch(base+"/api/approval/"+id+"/approve",{method:"POST",headers})).status,200);
    assert.equal(await pending,true);
    assert.equal((await fetch(base+"/api/approval/"+id+"/approve",{method:"POST",headers})).status,409);
  }finally{approvals.close();await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});}
});
