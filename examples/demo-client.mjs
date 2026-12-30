import { readFile } from "node:fs/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { issueToken } from "../dist/src/identity.js";

const token = issueToken(await readFile("agent-private.pem", "utf8"), "researcher", "my-gateway");
const client = new Client({ name: "synthetic-demo", version: "0.2.0" });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1:8787/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + token } }
  }));
  console.log("Visible tools:", (await client.listTools()).tools.map(t => t.name));
  console.log("Read:", await client.callTool({ name: "read_file", arguments: { path: "/demo/report.txt" } }));
  console.log("Open the local dashboard and approve or deny the write within 20 seconds.");
  console.log("Write:", await client.callTool({ name: "write_file", arguments: { path: "/demo/report.txt", content: "Synthetic approval test" } }, { timeout: 30000 }));
  console.log("Unadvertised delete (expected rejection):", await client.callTool({ name: "delete_file", arguments: { path: "/demo/report.txt" } }).catch(() => ({ isError: true, message: "Rejected" })));
} finally {
  await client.close();
}
