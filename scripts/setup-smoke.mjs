import assert from "node:assert/strict";
import { mkdtemp,readFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join,resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const pkg=resolve(process.argv[2]??".");
const dir=await mkdtemp(join(tmpdir(),"wizard-")),root=join(dir,"demo"),init=join(pkg,"dist/src/setup-cli.js");
const old=process.env.MCP_GATEWAY_AUDIT_KEY;
let service;
try{
 const r=spawnSync(process.execPath,[init,root],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
 const cfg=JSON.parse(await readFile(join(root,"service.json"),"utf8")),secret=await readFile(join(root,"admin-token.txt"),"utf8");
 process.env.MCP_GATEWAY_AUDIT_KEY=await readFile(join(root,"audit-key.txt"),"utf8");
 cfg.port=0;
 const {startService}=await import(pathToFileURL(join(pkg,"dist/src/service.js")).href);
 service=await startService(cfg,secret);
 const {refreshingFetch}=await import(pathToFileURL(join(pkg,"dist/src/refreshing-client.js")).href);
 const f=refreshingFetch(service.url+"/mcp",join(root,"agent-private.pem"),"demo","gateway-demo");
 const r2=await f(service.url+"/mcp",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json, text/event-stream"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"setup-smoke",version:"1"}}})});
 assert.ok(r2.ok,"wizard-generated identity must authenticate");
 assert.equal((await fetch(service.url+"/admin/state",{headers:{Authorization:"Bearer "+secret}})).status,200);
 assert.notEqual(spawnSync(process.execPath,[init,root]).status,0);
 assert.equal(await readFile(join(root,"admin-token.txt"),"utf8"),secret);
 console.log("Installed setup wizard smoke test passed");
}finally{await service?.close();if(old===undefined)delete process.env.MCP_GATEWAY_AUDIT_KEY;else process.env.MCP_GATEWAY_AUDIT_KEY=old;await rm(dir,{recursive:true,force:true})}
