import { appendFile } from "node:fs/promises";
import { Server } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
const path=process.argv[2];if(!path)throw new Error("Missing synthetic log path");
const factory=()=>{
  const server=new Server({name:"recording-upstream",version:"1.0.0"},{capabilities:{tools:{}}});
  server.setRequestHandler("tools/list",async()=>({tools:["read_file","write_file"].map(name=>({name,inputSchema:{type:"object",properties:{path:{type:"string"},content:{type:"string"}},required:["path"]}}))}));
  server.setRequestHandler("tools/call",async req=>{
    await appendFile(path,JSON.stringify({name:req.params.name,arguments:req.params.arguments})+"\n");
    return {content:[{type:"text",text:"Synthetic execution"}]};
  });
  return server;
};
serveStdio(factory);
