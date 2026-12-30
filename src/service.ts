import { version } from "./version.js";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { decide } from "./policy.js";
import { Catalog } from "./catalog.js";
import { Control } from "./control.js";
import { Journal } from "./journal.js";
import { authenticate, adminAuthorized } from "./identity.js";
import { Approvals } from "./approvals.js";
import { Audit, createGateway } from "./authorization.js";
import { dashboard } from "./dashboard.js";

export type UpstreamConfig={url:string;tokenEnv?:string}|{command:string;args:string[]};
export interface ServiceConfig {
  policy:string;audience:string;identities:Record<string,string>;
  upstream?:UpstreamConfig;upstreams?:Record<string,UpstreamConfig>;
  port?:number;stateFile?:string;auditFile?:string;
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
  if(typeof config.audience!=="string"||!config.audience||!config.identities||!!config.upstream===!!config.upstreams)throw Error("Configure exactly one upstream or a map of upstreams");
  const initialPolicy=JSON.parse(await readFile(config.policy,"utf8")) as unknown;
  const control=await Control.open(config.audience,initialPolicy,config.identities,config.stateFile);
  const clients:Client[]=[],catalog=new Catalog(),approvals=new Approvals();
  let audit:Audit|undefined;
  let handler:ReturnType<typeof createMcpHandler>|undefined;
  try{
    const checkpointEnv=process.env.MCP_GATEWAY_AUDIT_CHECKPOINT;
    if(checkpointEnv&&!config.auditFile)throw Error("Checkpoint requires auditFile");
    const checkpoint=checkpointEnv?JSON.parse(checkpointEnv) as {records:number;head:string}:undefined;
    if(checkpointEnv&&(!checkpoint||typeof checkpoint!=="object"||Array.isArray(checkpoint)))throw Error("Invalid external checkpoint");
    audit=new Audit(config.auditFile?new Journal(config.auditFile,process.env.MCP_GATEWAY_AUDIT_KEY??"",checkpoint):undefined);
    const activeAudit=audit;
    const entries=config.upstream?[[undefined,config.upstream] as const]:Object.entries(config.upstreams!);
    if(!entries.length||entries.length>16)throw Error("Configure 1 to 16 upstreams");
    for(const [namespace,up] of entries){
      const client=new Client({name:"mcp-gateway-upstream",version});clients.push(client);
      if("url" in up){
        const u=new URL(up.url);
        if((u.protocol!=="https:"&&!(allowLoopbackUpstream&&u.protocol==="http:"&&u.hostname==="127.0.0.1"))||u.username||u.password||u.hash||u.search)throw Error("Upstream must be a configured HTTPS endpoint");
        const token=up.tokenEnv?process.env[up.tokenEnv]:undefined;
        if(up.tokenEnv&&!token)throw Error("Upstream token environment variable is unset");
        await client.connect(new StreamableHTTPClientTransport(u,{requestInit:{redirect:"error",...(token?{headers:{Authorization:"Bearer "+token}}:{})},reconnectionOptions:{initialReconnectionDelay:1000,maxReconnectionDelay:1000,reconnectionDelayGrowFactor:1,maxRetries:0}}));
      }else{
        if(!up.command||!Array.isArray(up.args)||!up.args.every(x=>typeof x==="string"))throw Error("Invalid upstream command");
        await client.connect(new StdioClientTransport({command:up.command,args:up.args,stderr:"inherit"}));
      }
      catalog.add(client,(await client.listTools()).tools,namespace);
    }
    handler=createMcpHandler(({requestInfo})=>{
      const state=control.snapshot();
      const identity=authenticate(requestInfo?.headers.get("authorization"),state.keys,config.audience);
      if(!identity)throw Error("Unauthorized");
      const signal=requestInfo?.signal?AbortSignal.any([requestInfo.signal,state.controller.signal]):state.controller.signal;
      return createGateway(state.policy,identity.sub,catalog,activeAudit,approvals,identity.exp*1000,signal);
    },{responseMode:"json",maxRequestBodySize:MAX});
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
        if (path === "/admin/state" || path === "/admin/decision" || path === "/admin/control" || path === "/admin/preview" || path === "/admin/simulate") {
          if (!adminAuthorized(req.headers.authorization,secret)) return send(res,401,{error:"unauthorized"});
          if (path === "/admin/state" && req.method === "GET") return send(res,200,{
            pending:approvals.list(),audit:activeAudit.list(),journal:activeAudit.status(),catalog:catalog.status(),revision:control.snapshot().raw.revision,editable:control.view().editable,
            policy:[...control.snapshot().policy.principals].map(([principal,rules])=>({principal,tools:[...rules].map(([tool,rule])=>({tool,effect:rule.effect,argumentConstraints:!!rule.validate}))}))
          });
          if(path==="/admin/control"&&req.method==="GET")return send(res,200,control.view());
          if((path==="/admin/control"||path==="/admin/preview"||path==="/admin/simulate")&&req.method==="POST"){
            if(req.headers["content-type"]?.split(";")[0]!=="application/json")return send(res,415,{error:"json_required"});
            const data=JSON.parse((await body(req)).toString("utf8")) as Record<string,unknown>|null;
            if(!data||typeof data!=="object"||Array.isArray(data))return send(res,400,{error:"invalid_request"});
            if(path==="/admin/simulate"){
              if(typeof data.principal!=="string"||typeof data.tool!=="string")return send(res,400,{error:"invalid_simulation"});
              const state=control.snapshot();
              const result=!state.keys.has(data.principal)?{allowed:false,reason:"identity_not_registered"}:!catalog.has(data.tool)?{allowed:false,reason:"tool_not_available_upstream"}:await decide(state.policy,data.principal,data.tool,data.arguments??{});
              return send(res,200,{...result,revision:state.raw.revision,simulation:true});
            }
            if(!data.identities||typeof data.identities!=="object"||Array.isArray(data.identities))return send(res,400,{error:"invalid_identities"});
            try{
              const identities=data.identities as Record<string,string>;
              if(path==="/admin/preview")return send(res,200,await control.preview(data.policy,identities));
              if(data.confirm!==true||typeof data.revision!=="number")return send(res,400,{error:"confirmation_required"});
              const updated=await control.commit(data.revision,data.policy,identities,rev=>activeAudit.write("administrator","policy_identity","result","change_intent_revision_"+rev,"control_change"));
              return send(res,200,updated);
            }catch{return send(res,409,{error:"control_update_rejected"})}
          }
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
        if (!authenticate(req.headers.authorization,control.snapshot().keys,config.audience)) { res.setHeader("WWW-Authenticate","Bearer");return send(res,401,{error:"unauthorized"}); }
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
    return { url:"http://127.0.0.1:"+actualPort, close:async()=>{approvals.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));try{await mcp.close()}finally{await Promise.allSettled(clients.map(c=>c.close()));try{activeAudit.close()}finally{control.close()}}} };
  } catch(error){approvals.close();await handler?.close().catch(()=>undefined);await Promise.allSettled(clients.map(c=>c.close()));try{audit?.close()}finally{control.close()}throw error}
}

export async function readServiceConfig(path:string):Promise<ServiceConfig>{
  return JSON.parse(await readFile(path,"utf8")) as ServiceConfig;
}
