import { createServer, type Server } from "node:http";
import { equalSecret } from "./identity.js";
import type { Approvals } from "./approvals.js";

export interface AuditEvent {
  timestamp: string;
  type: "tool_decision";
  principal: string;
  tool: string;
  decision: string;
  reason: string;
}
export class Audit {
  private readonly events: AuditEvent[] = [];
  record(principal: string, tool: string, decision: string, reason: string): void {
    const event: AuditEvent = { timestamp: new Date().toISOString(), type: "tool_decision", principal, tool, decision, reason };
    this.events.push(event);
    if (this.events.length > 500) this.events.shift();
    process.stderr.write(JSON.stringify(event) + "\n");
  }
  list(): AuditEvent[] { return this.events.slice().reverse(); }
}
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCP Gateway</title><style>body{font:15px system-ui;background:#101218;color:#e9eaf0;margin:0}main{max-width:980px;margin:auto;padding:32px}header{border-bottom:1px solid #30333d;padding-bottom:20px}h1{font-size:28px}h2{font-size:19px}p,small{color:#a8adbc}section,article{background:#191c24;border:1px solid #30333d;border-radius:10px;padding:18px;margin:14px 0}input,button{font:inherit;padding:10px;border:1px solid #444958;border-radius:6px;background:#222633;color:inherit}input{width:min(80%,420px)}button{cursor:pointer;margin:5px}button.approve{background:#176442}button.reject{background:#792d35}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#11141a;padding:12px}li{padding:8px;border-bottom:1px solid #30333d;overflow-wrap:anywhere}.metric{font-size:28px;color:#bda4ff}</style><main><header><small>LOCAL CONTROL PLANE</small><h1>MCP Permission Gateway</h1><p>Review live requests and inspect authorization decisions.</p><input id="token" type="password" autocomplete="off" placeholder="Administrator token"><button id="connect">Connect</button><span id="status" role="status"></span></header><section><h2>Pending approvals <span class="metric" id="count">0</span></h2><div id="pending"></div></section><section><h2>Decision history</h2><ol id="events"></ol></section></main><script src="/app.js" defer></script></html>';
const script = String.raw`(() => {
  const $ = id => document.getElementById(id);
  let token = "", timer, busy = false;
  const el = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node; };
  async function api(path, method = "GET") {
    const response = await fetch(path, { method, headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (!response.ok) throw Error("Request failed (" + response.status + ")");
    return response.json();
  }
  async function refresh() {
    if (!token || busy) return;
    busy = true;
    try {
      const data = await api("/api/status");
      $("status").textContent = " Connected";
      $("count").textContent = data.pending.length;
      $("pending").replaceChildren();
      for (const item of data.pending) {
        const card = el("article", "");
        card.append(el("strong", item.principal + " requests " + item.tool), el("p", "Expires " + new Date(item.expiresAt).toLocaleTimeString()), el("pre", JSON.stringify(item.arguments, null, 2)));
        for (const action of ["approve", "reject"]) {
          const button = el("button", action === "approve" ? "Approve this request" : "Reject");
          button.className = action;
          button.onclick = async () => {
            if (!window.confirm(action + " this exact request?")) return;
            button.disabled = true;
            try { await api("/api/approval/" + item.id + "/" + action, "POST"); }
            catch (e) { $("status").textContent = String(e); }
            finally { button.disabled = false; await refresh(); }
          };
          card.append(button);
        }
        $("pending").append(card);
      }
      if (!data.pending.length) $("pending").append(el("p", "No pending requests."));
      $("events").replaceChildren(...data.events.map(e => el("li", e.timestamp + " | " + e.principal + " | " + e.tool + " | " + e.decision + " | " + e.reason)));
    } catch (e) { $("status").textContent = String(e); $("pending").replaceChildren(); $("events").replaceChildren(); }
    finally { busy = false; }
  }
  $("connect").onclick = () => { token = $("token").value; $("token").value = ""; clearInterval(timer); refresh(); timer = setInterval(refresh, 1500); };
})();`;

export async function startAdmin(port: number, token: string, approvals: Approvals, audit: Audit): Promise<Server> {
  if (token.length < 32) throw new Error("Administrator token must have at least 32 characters");
  const host = "127.0.0.1:" + port;
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const send = (status: number, type: string, body: string) => { res.writeHead(status, {"Content-Type":type}); res.end(body); };
    const json = (status: number, body: unknown) => send(status, "application/json", JSON.stringify(body));
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== "http://" + host))
      return json(403, {error:"invalid_origin"});
    if (req.method === "GET" && req.url === "/") return send(200, "text/html; charset=utf-8", html);
    if (req.method === "GET" && req.url === "/app.js") return send(200, "application/javascript; charset=utf-8", script);
    if (!equalSecret(req.headers.authorization ?? "", "Bearer " + token)) return json(401, {error:"unauthorized"});
    if (req.method === "GET" && req.url === "/api/status") return json(200, {pending:approvals.list(),events:audit.list()});
    const match = /^\/api\/approval\/([a-f0-9-]{36})\/(approve|reject)$/.exec(req.url ?? "");
    if (req.method === "POST" && match) {
      const accepted = approvals.decide(match[1]!, match[2] === "approve");
      return json(accepted ? 200 : 409, {accepted});
    }
    return json(404, {error:"not_found"});
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  await new Promise<void>((resolve,reject) => { server.once("error",reject); server.listen(port,"127.0.0.1",()=>{server.removeListener("error",reject);resolve();}); });
  return server;
}
