import assert from "node:assert/strict";
import { mkdtemp, writeFile, copyFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
const image=process.argv[2];if(!image)throw Error("image required");
const dir=await mkdtemp(join(tmpdir(),"gateway-docker-"));
await chmod(dir,0o755);
const policy=join(dir,"policy.json");
await writeFile(policy,JSON.stringify({version:1,principals:{smoke:{tools:{read_file:"allow"}}}}),{mode:0o644});
await copyFile(resolve("dist/test/fixtures/fake-upstream.js"),join(dir,"fixture.js"));
await chmod(join(dir,"fixture.js"),0o644);
const client=new Client({name:"docker-smoke",version:"1"});
try {
  const args=["run","--rm","-i","--network","none","--cap-drop","ALL","--security-opt","no-new-privileges","-v",dir+":/app/fixture:ro",image,"--config","/app/fixture/policy.json","--principal","smoke","--","node","/app/fixture/fixture.js"];
  await client.connect(new StdioClientTransport({command:"docker",args,stderr:"inherit"}));
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name),["read_file"]);
  const read=await client.callTool({name:"read_file",arguments:{path:"/workspace/report.txt"}});
  assert.notEqual(read.isError,true);
  assert.equal((await client.callTool({name:"write_file",arguments:{path:"/workspace/report.txt",content:"blocked"}})).isError,true);
  console.log("Docker stdio enforcement passed");
}finally{await client.close().catch(()=>undefined);await rm(dir,{recursive:true,force:true})}
