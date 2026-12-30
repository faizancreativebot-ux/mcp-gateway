#!/usr/bin/env node
import { startService, readServiceConfig } from "./service.js";
async function main(){
  const path=process.argv[2];
  if(!path)throw new Error("Usage: node dist/src/service-cli.js service.json");
  const server=await startService(await readServiceConfig(path),process.env.MCP_GATEWAY_ADMIN_TOKEN??"");
  process.stderr.write("Gateway and dashboard: "+server.url+"\n");
  let closing=false;
  const stop=()=>{if(!closing){closing=true;void server.close().catch(()=>{process.exitCode=1})}};
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
}
main().catch(()=>{process.stderr.write("Gateway service startup failed. Verify configuration, credentials and upstream availability.\n");process.exitCode=1});
