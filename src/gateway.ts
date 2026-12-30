import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Server } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { decide, loadPolicy } from "./policy.js";

export interface Options {
  config: string;
  principal: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
}
const audit = (principal: string, tool: string, decision: string, reason: string) =>
  process.stderr.write(JSON.stringify({ timestamp: new Date().toISOString(), type: "tool_decision", principal, tool, decision, reason }) + "\n");

export async function start(options: Options) {
  const policy = await loadPolicy(options.config);
  if (!policy.principals.has(options.principal))
    throw new Error("Principal is not configured: " + options.principal);

  const upstreamTransport = new StdioClientTransport({
    command: options.command, args: options.args, env: options.env ?? {},
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }), stderr: "inherit"
  });
  const upstream = new Client({ name: "mcp-permission-gateway-upstream", version: "0.1.0" });

  try {
    await upstream.connect(upstreamTransport);
    const { tools } = await upstream.listTools();
    const catalog = new Map(tools.map(tool => [tool.name, tool]));
    if (catalog.size !== tools.length) throw new Error("Upstream advertised duplicate tool names");
    const visible = tools.filter(tool => policy.principals.get(options.principal)?.get(tool.name)?.effect === "allow");

    const handle = serveStdio(() => {
      const server = new Server({ name: "mcp-permission-gateway", version: "0.1.0" }, { capabilities: { tools: { listChanged: false } } });
      server.setRequestHandler("tools/list", async () => ({ tools: visible }));
      server.setRequestHandler("tools/call", async request => {
        const name = request.params.name;
        const args = request.params.arguments ?? {};
        if (!catalog.has(name)) {
          audit(options.principal, name, "deny", "tool_not_available_upstream");
          return { content: [{ type: "text" as const, text: "Blocked: tool_not_available_upstream" }], isError: true };
        }
        const result = await decide(policy, options.principal, name, args);
        audit(options.principal, name, result.allowed ? "allow" : "deny", result.reason);
        if (!result.allowed)
          return { content: [{ type: "text" as const, text: "Blocked: " + result.reason }], isError: true };
        const output = await upstream.callTool({ name, arguments: args });
        return server.projectCallToolResult(output, catalog.get(name)?.outputSchema);
      });
      return server;
    }, { onerror: () => process.stderr.write('{"type":"gateway_error","code":"downstream_protocol_error"}\n') });

    let closing: Promise<void> | undefined;
    return { close: () => closing ??= (async () => { await handle.close(); await upstream.close(); })() };
  } catch (error) {
    await upstream.close().catch(() => undefined);
    throw error;
  }
}
