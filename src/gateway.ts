import { version } from "./version.js";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadPolicy } from "./policy.js";
import { Catalog } from "./catalog.js";
import { Audit, createGateway } from "./authorization.js";
export interface Options {
  config: string;
  principal: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
}
export async function start(options: Options) {
  const policy = await loadPolicy(options.config);
  if (!policy.principals.has(options.principal)) throw new Error("Principal is not configured");
  const upstream = new Client({ name: "mcp-permission-gateway-upstream", version });
  try {
    await upstream.connect(new StdioClientTransport({
      command: options.command, args: options.args, env: options.env ?? {},
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }), stderr: "inherit"
    }));
    const { tools } = await upstream.listTools();
    const catalog=new Catalog();catalog.add(upstream,tools);
    const audit = new Audit();
    const handle = serveStdio(() => createGateway(policy, options.principal, catalog, audit));
    let closing: Promise<void> | undefined;
    return { close: () => closing ??= (async () => { try { await handle.close(); } finally { await upstream.close(); } })() };
  } catch (error) { await upstream.close().catch(() => undefined); throw error; }
}
