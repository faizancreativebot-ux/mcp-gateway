import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { loadPolicy } from "./policy.js";
import { loadKeys, authenticate, adminAuthorized } from "./identity.js";
import { Approvals } from "./approvals.js";
import { Audit, createGateway } from "./authorization.js";
import { dashboard } from "./dashboard.js";

export interface ServiceConfig {
  policy: string; audience: string; identities: Record<string,string>;
  upstream: { url: string; tokenEnv?: string } | { command: string; args: string[] };
  port?: number;
}
const MAX = 1024 * 1024;
async function body(req: IncomingMessage) {
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.from(chunk); size += buf.length;
    if (size > MAX) throw new Error("body_too_large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}
const send = (res: ServerResponse, code: number, value: unknown) => {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
};
const assets = dashboard();
export async function startService(config: ServiceConfig, secret: string, allowLoopbackUpstream = false) {
  if (!/^[A-Za-z0-9_-]{43,}$/.test(secret)) throw new Error("Set MCP_GATEWAY_ADMIN_TOKEN to at least 32 random bytes in base64url");
  if (typeof config.audience !== "string" || !config.audience || !config.identities || !config.upstream) throw new Error("Invalid configuration");
  const policy = await loadPolicy(config.policy);
  const keys = loadKeys(config.identities);
  for (const principal of keys.keys()) if (!policy.principals.has(principal)) throw new Error("Identity has no policy");
  const upstream = new Client({ name:"mcp-gateway-upstream", version:"0.2.0" });
  const approvals = new Approvals(), audit = new Audit();
  let handler: ReturnType<typeof createMcpHandler> | undefined;
  try {
    if ("url" in config.upstream) {
      const u = new URL(config.upstream.url);
      if ((u.protocol !== "https:" && !(allowLoopbackUpstream && u.protocol === "http:" && u.hostname === "127.0.0.1")) || u.username || u.password || u.hash || u.search) throw new Error("Upstream must be a configured HTTPS endpoint without credentials, query or fragment");
      const token = config.upstream.tokenEnv ? process.env[config.upstream.tokenEnv] : undefined;
      if (config.upstream.tokenEnv && !token) throw new Error("Upstream token environment variable is unset");
      await upstream.connect(new StreamableHTTPClientTransport(u, {
        requestInit: { redirect: "error", ...(token ? { headers: { Authorization: "Bearer " + token } } : {}) },
        reconnectionOptions: { initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1, maxRetries: 0 }
      }));
    } else {
      if (!config.upstream.command || !Array.isArray(config.upstream.args) || !config.upstream.args.every(x => typeof x === "string")) throw new Error("Invalid upstream command");
      await upstream.connect(new StdioClientTransport({ command: config.upstream.command, args: config.upstream.args, stderr:"inherit" }));
    }
    const { tools } = await upstream.listTools();
    if (new Set(tools.map(x=>x.name)).size !== tools.length) throw new Error("Duplicate upstream tools");
    handler = createMcpHandler(({requestInfo}) => {
      const identity = authenticate(requestInfo?.headers.get("authorization"), keys, config.audience);
      if (!identity) throw new Error("Unauthorized");
      return createGateway(policy, identity.sub, upstream, tools, audit, approvals, identity.exp * 1000, requestInfo?.signal);
    }, { responseMode:"json", maxRequestBodySize:MAX });
    const mcp = handler;
    let actualPort = config.port ?? 8787;
    if (!Number.isInteger(actualPort) || actualPort < 0 || actualPort > 65535) throw new Error("Invalid port");
    let inFlight = 0;
    const server = createServer({maxHeaderSize:16384,requestTimeout:15000,headersTimeout:10000}, async (req,res) => {
      const host = "127.0.0.1:" + actualPort;
      res.setHeader("Cache-Control","no-store");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("X-Frame-Options","DENY");
      res.setHeader("Referrer-Policy","no-referrer");
      res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== "http://" + host)) return send(res,403,{error:"invalid_host_or_origin"});
      if (++inFlight > 128) { inFlight--; return send(res,503,{error:"capacity"}); }
      const abort = new AbortController();
      const closed = () => { if (!res.writableFinished) abort.abort(); };
      res.on("close",closed);
      try {
        const path = req.url;
        if (req.method === "GET" && (path === "/" || path === "/dashboard.css" || path === "/dashboard.js")) {
          const [type,data] = path === "/" ? ["text/html",assets.html] : path === "/dashboard.css" ? ["text/css",assets.css] : ["text/javascript",assets.js];
          res.writeHead(200,{"Content-Type":type+"; charset=utf-8"});res.end(data);return;
        }
        if (path === "/admin/state" || path === "/admin/decision") {
          if (!adminAuthorized(req.headers.authorization,secret)) return send(res,401,{error:"unauthorized"});
          if (path === "/admin/state" && req.method === "GET") return send(res,200,{
            pending:approvals.list(),audit:audit.list(),
            policy:[...policy.principals].map(([principal,rules])=>({principal,tools:[...rules].map(([tool,rule])=>({tool,effect:rule.effect,argumentConstraints:!!rule.validate}))}))
          });
          if (path === "/admin/decision" && req.method === "POST") {
            if (req.headers["content-type"]?.split(";")[0] !== "application/json") return send(res,415,{error:"json_required"});
            const data = JSON.parse((await body(req)).toString("utf8")) as {id?:unknown;allow?:unknown}|null;
            if (!data || typeof data.id !== "string" || typeof data.allow !== "boolean") return send(res,400,{error:"invalid_decision"});
            const accepted=approvals.decide(data.id,data.allow);
            return send(res,accepted?200:409,{ok:accepted});
          }
          return send(res,405,{error:"method_not_allowed"});
        }
        if (path !== "/mcp") return send(res,404,{error:"not_found"});
        if (!authenticate(req.headers.authorization,keys,config.audience)) { res.setHeader("WWW-Authenticate","Bearer");return send(res,401,{error:"unauthorized"}); }
        if (req.method !== "POST") { res.setHeader("Allow","POST");return send(res,405,{error:"method_not_allowed"}); }
        if (req.headers["content-type"]?.split(";")[0] !== "application/json") return send(res,415,{error:"json_required"});
        const bytes = await body(req);
        const message = JSON.parse(bytes.toString("utf8")) as {method?:unknown}|null;
        if (!message || Array.isArray(message) || typeof message.method !== "string" || !["initialize","notifications/initialized","ping","server/discover","tools/list","tools/call"].includes(message.method)) return send(res,400,{error:"unsupported_method"});
        const headers = new Headers();
        for (const [key,value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(key,value);
        const request = new Request("http://"+host+"/mcp",{method:"POST",headers,body:new Uint8Array(bytes),signal:abort.signal});
        const response = await mcp.fetch(request);
        res.statusCode=response.status;
        response.headers.forEach((v,k)=>{if(!["transfer-encoding","connection","content-length"].includes(k))res.setHeader(k,v)});
        if(response.body) await pipeline(Readable.fromWeb(response.body as never),res,{signal:abort.signal}); else res.end();
      } catch (error) {
        if (!res.headersSent && !res.destroyed) send(res,error instanceof SyntaxError?400:error instanceof Error&&error.message==="body_too_large"?413:500,{error:"request_failed"});
        else if (!res.destroyed) res.destroy();
      } finally { inFlight--; res.removeListener("close",closed); }
    });
    await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(actualPort,"127.0.0.1",()=>{server.removeListener("error",reject);resolve()})});
    const addr=server.address(); if (!addr || typeof addr==="string") throw new Error("No server address");
    actualPort=addr.port;
    return { url:"http://127.0.0.1:"+actualPort, close:async()=>{approvals.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));try{await mcp.close()}finally{await upstream.close()}} };
  } catch(error){approvals.close();await handler?.close().catch(()=>undefined);await upstream.close().catch(()=>undefined);throw error}
}

export async function readServiceConfig(path:string):Promise<ServiceConfig>{
  return JSON.parse(await readFile(path,"utf8")) as ServiceConfig;
}
