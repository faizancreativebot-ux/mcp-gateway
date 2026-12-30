import { version } from "./version.js";
import { Server } from "@modelcontextprotocol/server";
import type { Catalog } from "./catalog.js";
import type { Journal } from "./journal.js";
import type { CompiledPolicy } from "./policy.js";
import { decide } from "./policy.js";
import type { Approvals } from "./approvals.js";

export type AuditEvent = { timestamp: string; type: "tool_decision" | "control_change"; principal: string; tool: string; decision: string; reason: string };
export class Audit {
  private rows: AuditEvent[] = [];
  constructor(private journal?:Journal){}
  write(principal: string, tool: string, decision: string, reason: string,type:AuditEvent["type"]="tool_decision") {
    const event: AuditEvent = { timestamp: new Date().toISOString(), type, principal, tool, decision, reason };
    this.journal?.append(event);
    this.rows.push(event);
    if (this.rows.length > 500) this.rows.shift();
    process.stderr.write(JSON.stringify(event) + "\n");
  }
  list() { return this.journal?.list()??this.rows.map(row => ({ ...row })); }
  status(){return this.journal?.status()??{persistent:false,records:this.rows.length,head:null,healthy:true}}
  close(){this.journal?.close()}
}
export function createGateway(policy: CompiledPolicy, principal: string, catalog: Catalog, audit: Audit, approvals?: Approvals, expiresAt = Infinity, requestSignal?: AbortSignal) {
  const rules = policy.principals.get(principal);
  if (!rules) throw new Error("Unconfigured principal");
  const visible = catalog.list().filter(tool => {
    const effect = rules.get(tool.name)?.effect;
    return effect === "allow" || (effect === "review" && approvals !== undefined);
  });
  const server = new Server({ name: "mcp-permission-gateway", version }, { capabilities: { tools: { listChanged: false } } });
  const blocked = (tool: string, reason: string) => {
    audit.write(principal, tool, "deny", reason);
    return { content: [{ type: "text" as const, text: "Blocked: " + reason }], isError: true };
  };
  server.setRequestHandler("tools/list", async () => ({ tools: Date.now() < expiresAt && !requestSignal?.aborted ? visible : [] }));
  server.setRequestHandler("tools/call", async (request, ctx) => {
    const name = request.params.name;
    const args = structuredClone(request.params.arguments ?? {});
    const signal = requestSignal ? AbortSignal.any([ctx.mcpReq.signal, requestSignal]) : ctx.mcpReq.signal;
    if (signal.aborted || Date.now() >= expiresAt) return blocked(name, "identity_expired_or_cancelled");
    if (!catalog.has(name)) return blocked(name, "tool_not_available_upstream");
    const decision = await decide(policy, principal, name, args);
    if (decision.reason === "approval_required") {
      if (!approvals) return blocked(name, "approval_unavailable");
      audit.write(principal, name, "review", "approval_requested");
      if (!(await approvals.request(principal, name, args, signal))) return blocked(name, "approval_denied_expired_or_cancelled");
    } else if (!decision.allowed) return blocked(name, decision.reason);
    if (signal.aborted || Date.now() >= expiresAt) return blocked(name, "identity_expired_or_cancelled");
    if (!(await catalog.verify(name,signal))) return blocked(name,"upstream_integrity_check_failed");
    if (signal.aborted || Date.now() >= expiresAt) return blocked(name, "identity_expired_or_cancelled");
    audit.write(principal, name, "allow", decision.reason === "approval_required" ? "human_approved" : decision.reason);
    try {
      const output = await catalog.call(name,args,signal);
      audit.write(principal, name, "result", output.isError ? "upstream_tool_error" : "upstream_completed");
      return server.projectCallToolResult(output, catalog.get(name)?.outputSchema);
    } catch {
      try{audit.write(principal, name, "result", "upstream_outcome_unknown")}catch{}
      return { content: [{ type: "text" as const, text: "Upstream failed; execution outcome may be unknown. Do not automatically retry." }], isError: true };
    }
  });
  return server;
}
