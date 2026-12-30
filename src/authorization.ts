import { Server } from "@modelcontextprotocol/server";
import type { Client, Tool } from "@modelcontextprotocol/client";
import type { CompiledPolicy } from "./policy.js";
import { decide } from "./policy.js";
import type { Approvals } from "./approvals.js";

export type AuditEvent = { timestamp: string; type: "tool_decision"; principal: string; tool: string; decision: string; reason: string };
export class Audit {
  private rows: AuditEvent[] = [];
  write(principal: string, tool: string, decision: string, reason: string) {
    const event: AuditEvent = { timestamp: new Date().toISOString(), type: "tool_decision", principal, tool, decision, reason };
    this.rows.push(event);
    if (this.rows.length > 500) this.rows.shift();
    process.stderr.write(JSON.stringify(event) + "\n");
  }
  list() { return this.rows.map(row => ({ ...row })); }
}
export function createGateway(policy: CompiledPolicy, principal: string, upstream: Client, tools: Tool[], audit: Audit, approvals?: Approvals, expiresAt = Infinity, requestSignal?: AbortSignal) {
  const catalog = new Map(tools.map(tool => [tool.name, tool]));
  if (catalog.size !== tools.length) throw new Error("Duplicate upstream tools");
  const rules = policy.principals.get(principal);
  if (!rules) throw new Error("Unconfigured principal");
  const visible = tools.filter(tool => {
    const effect = rules.get(tool.name)?.effect;
    return effect === "allow" || (effect === "review" && approvals !== undefined);
  });
  const server = new Server({ name: "mcp-permission-gateway", version: "0.2.0" }, { capabilities: { tools: { listChanged: false } } });
  const blocked = (tool: string, reason: string) => {
    audit.write(principal, tool, "deny", reason);
    return { content: [{ type: "text" as const, text: "Blocked: " + reason }], isError: true };
  };
  server.setRequestHandler("tools/list", async () => ({ tools: Date.now() < expiresAt ? visible : [] }));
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
    audit.write(principal, name, "allow", decision.reason === "approval_required" ? "human_approved" : decision.reason);
    try {
      const output = await upstream.callTool({ name, arguments: args }, { signal, timeout: 30000 });
      audit.write(principal, name, "result", output.isError ? "upstream_tool_error" : "upstream_completed");
      return server.projectCallToolResult(output, catalog.get(name)?.outputSchema);
    } catch {
      audit.write(principal, name, "result", "upstream_outcome_unknown");
      return { content: [{ type: "text" as const, text: "Upstream failed; execution outcome may be unknown. Do not automatically retry." }], isError: true };
    }
  });
  return server;
}
