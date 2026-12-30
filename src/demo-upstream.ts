import { Server } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
serveStdio(()=>{
  const server=new Server({name:"gateway-synthetic-demo",version:"1"},{capabilities:{tools:{}}});
  server.setRequestHandler("tools/list",async()=>({tools:["read_note","write_note","delete_note"].map(name=>({name,description:"Synthetic operation; no external side effects",inputSchema:{type:"object" as const,properties:{text:{type:"string"}},additionalProperties:false}}))}));
  server.setRequestHandler("tools/call",async req=>({content:[{type:"text" as const,text:"Synthetic execution: "+req.params.name}]}));
  return server;
});
