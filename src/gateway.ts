import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Server, createMcpHandler } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createServer as createHttpsServer } from "node:https";
import { readFile } from "node:fs/promises";
import type { TLSSocket } from "node:tls";
import type { Server as HttpServer } from "node:http";
import { decide, loadPolicy } from "./policy.js";
import { Approvals } from "./approvals.js";
import { Audit, startAdmin } from "./admin.js";
import { authenticatedPeer, normalizeFingerprint } from "./identity.js";

export interface Options {
  config: string;
  principal: string;
  command?: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
  upstreamUrl?: string;
  upstreamToken?: string;
  admin?: { port: number; token: string };
  remote?: { host: string; port: number; authority: string; key: string; cert: string; ca: string; fingerprint: string };
}
const blocked = (reason: string) => ({ content: [{ type: "text" as const, text: "Blocked: " + reason }], isError: true as const });

export async function start(options: Options) {
  const policy = await loadPolicy(options.config);
  const rules = policy.principals.get(options.principal);
  if (!rules) throw new Error("Principal is not configured");
  if (Boolean(options.command) === Boolean(options.upstreamUrl)) throw new Error("Choose exactly one upstream");
  const approvals = new Approvals();
  const audit = new Audit();
  if ([...rules.values()].some(rule => rule.effect === "review") && !options.admin)
    throw new Error("Review rules require the local administrator dashboard");

  const upstreamTransport = options.upstreamUrl ? (() => {
    const url = new URL(options.upstreamUrl!);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error("Remote upstream must be an operator configured HTTPS endpoint");
    const guardedFetch: typeof fetch = (input, init) => {
      const target = new URL(input instanceof Request ? input.url : input.toString());
      if (target.origin !== url.origin || target.pathname !== url.pathname || target.search !== url.search || target.username || target.password)
        throw new Error("Unexpected upstream URL");
      return fetch(input, { ...init, redirect: "error" });
    };
    return new StreamableHTTPClientTransport(url, {
      fetch: guardedFetch,
      ...(options.upstreamToken ? {requestInit:{headers:{Authorization:"Bearer " + options.upstreamToken}}} : {})
    });
  })() : new StdioClientTransport({
    command: options.command!, args: options.args, env: options.env ?? {},
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }), stderr: "inherit"
  });
  const upstream = new Client({ name: "mcp-permission-gateway-upstream", version: "0.2.0" }, {inputRequired:{autoFulfill:false}});
  let admin: HttpServer | undefined;
  let stopIngress: (() => Promise<void>) | undefined;
  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    approvals.close();
    const closeAdmin = admin ? new Promise<void>(resolve => {admin!.close(()=>resolve());admin!.closeAllConnections();}) : Promise.resolve();
    await Promise.allSettled([stopIngress?.(), closeAdmin, upstream.close()]);
  })();

  try {
    await upstream.connect(upstreamTransport);
    const { tools } = await upstream.listTools();
    const catalog = new Map(tools.map(tool => [tool.name, tool]));
    if (catalog.size !== tools.length) throw new Error("Upstream advertised duplicate tool names");
    const visible = tools.filter(tool => {const rule=rules.get(tool.name);return rule?.effect === "allow" || rule?.effect === "review";});
    const buildServer = () => {
      const server = new Server({ name: "mcp-permission-gateway", version: "0.2.0" }, { capabilities: { tools: { listChanged: false } },inputRequired:{legacyShim:false} });
      server.setRequestHandler("tools/list", async () => ({ tools: visible }));
      server.setRequestHandler("tools/call", async (request, ctx) => {
        const name = request.params.name;
        const args = structuredClone(request.params.arguments ?? {});
        const signal = ctx.mcpReq.signal;
        const log = (decision: string, reason: string) => audit.record(options.principal,name,decision,reason);
        if (signal.aborted || Buffer.byteLength(JSON.stringify(args)) > 65_536) {log("deny","request_invalid_or_cancelled");return blocked("request_invalid_or_cancelled");}
        const tool = catalog.get(name);
        if (!tool) {log("deny","tool_not_available_upstream");return blocked("tool_not_available_upstream");}
        const result = await decide(policy,options.principal,name,args);
        if (result.reason === "approval_required") {
          log("review","approval_required");
          const approved = await approvals.request(options.principal,name,args,signal);
          if (!approved) {log("deny","approval_rejected_expired_or_cancelled");return blocked("approval_rejected_expired_or_cancelled");}
        } else if (!result.allowed) {log("deny",result.reason);return blocked(result.reason);}
        if (signal.aborted || closing) {log("deny","request_cancelled");return blocked("request_cancelled");}
        log("allow",result.reason === "approval_required" ? "human_approved" : result.reason);
        try {
          const output = await upstream.callTool({ name, arguments: args }, {signal,timeout:30_000,toolDefinition:tool});
          log("outcome",output.isError ? "upstream_tool_error" : "upstream_returned");
          return server.projectCallToolResult(output,tool.outputSchema);
        } catch {
          log("outcome","upstream_failed_execution_unknown");
          return {content:[{type:"text" as const,text:"Upstream call failed; execution outcome may be unknown. Do not automatically retry."}],isError:true};
        }
      });
      return server;
    };
    if (options.admin) admin = await startAdmin(options.admin.port,options.admin.token,approvals,audit);
    if (options.remote) {
      const config = options.remote;
      const fingerprint = normalizeFingerprint(config.fingerprint);
      const handler = createMcpHandler(buildServer,{responseMode:"json"});
      const nodeHandler = toNodeHandler(handler);
      const server = createHttpsServer({
        key:await readFile(config.key),cert:await readFile(config.cert),ca:await readFile(config.ca),
        requestCert:true,rejectUnauthorized:true,minVersion:"TLSv1.2"
      }, (req,res) => {
        if (!authenticatedPeer(req.socket as TLSSocket,fingerprint) || req.headers.host !== config.authority || req.headers.origin !== undefined || req.url !== "/mcp") {
          res.writeHead(403);res.end();return;
        }
        void Promise.resolve(nodeHandler(req,res)).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end();});
      });
      server.requestTimeout = 40_000;
      server.headersTimeout = 10_000;
      stopIngress = async () => {await handler.close();await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});};
      await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(config.port,config.host,()=>{server.removeListener("error",reject);resolve();});});
      process.stderr.write("MCP HTTPS listener started\n");
    } else {
      const handle = serveStdio(buildServer,{onerror:()=>process.stderr.write('{"type":"gateway_error","code":"downstream_protocol_error"}\n')});
      stopIngress = () => handle.close();
    }
    return { close };
  } catch (error) { await close(); throw error; }
}
