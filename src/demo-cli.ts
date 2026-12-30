#!/usr/bin/env node
import { resolve,join } from "node:path";
import { Client,StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { refreshingFetch } from "./refreshing-client.js";
async function main(){
  if(process.argv[2]==="--help"){console.log("Usage: mcp-gateway-demo [demo-directory]");return}
  const root=resolve(process.argv[2]??"gateway-demo"),url="http://127.0.0.1:8787/mcp";
  const client=new Client({name:"synthetic-demo",version:"1"});
  try{
    await client.connect(new StreamableHTTPClientTransport(new URL(url),{fetch:refreshingFetch(url,join(root,"agent-private.pem"),"demo","gateway-demo")}));
    console.log("Visible tools:",(await client.listTools()).tools.map(t=>t.name));
    console.log(await client.callTool({name:"read_note",arguments:{}}));
    console.log("Approve or deny the synthetic write in the dashboard within 20 seconds.");
    console.log(await client.callTool({name:"write_note",arguments:{text:"Demo only"}},{timeout:30000}));
    console.log("Delete request:",await client.callTool({name:"delete_note",arguments:{}}));
  }finally{await client.close()}
}
main().catch(()=>{console.error("Demo failed. Verify the local service and configuration.");process.exitCode=1});
