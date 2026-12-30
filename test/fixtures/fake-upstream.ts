import { Server } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

const server = new Server({ name: "gateway-test-upstream", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler("tools/list", async () => ({
  tools: [
    { name: "read_file", description: "Read a workspace file", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
    { name: "write_file", description: "Write a workspace file", inputSchema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } }
  ]
}));
server.setRequestHandler("tools/call", async request => ({
  content: [{ type: "text", text: "EXECUTED " + request.params.name + " " + String(request.params.arguments?.path ?? "") }]
}));
serveStdio(() => server);
