import { readFile } from "node:fs/promises";
import { fromJsonSchema } from "@modelcontextprotocol/server";

export interface ToolRule {
  effect: "allow" | "deny" | "review";
  validate?: (args: unknown) => Promise<boolean>;
}
export interface CompiledPolicy {
  principals: Map<string, Map<string, ToolRule>>;
}
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

async function compileRule(raw: unknown, label: string): Promise<ToolRule> {
  if (raw === "allow" || raw === "deny" || raw === "review") return { effect: raw };
  if (!record(raw) || (raw.effect !== "allow" && raw.effect !== "deny" && raw.effect !== "review"))
    throw new Error("Invalid policy rule: " + label);
  if (Object.keys(raw).some(k => k !== "effect" && k !== "arguments"))
    throw new Error("Unsupported rule field: " + label);
  if (raw.arguments === undefined) return { effect: raw.effect };
  if (raw.effect === "deny" || !record(raw.arguments) || raw.arguments.type !== "object")
    throw new Error("Invalid argument schema: " + label);
  const validator = fromJsonSchema<unknown>(raw.arguments as never);
  return {
    effect: raw.effect,
    validate: async args => {
      try {
        return (await validator["~standard"].validate(args)).issues === undefined;
      } catch {
        return false;
      }
    }
  };
}

export async function compilePolicy(input: unknown): Promise<CompiledPolicy> {
  if (!record(input) || input.version !== 1 || !record(input.principals))
    throw new Error("Policy must contain version: 1 and a principals object");
  if (Object.keys(input).some(k => k !== "version" && k !== "principals"))
    throw new Error("Unsupported policy field");
  const principals = new Map<string, Map<string, ToolRule>>();
  for (const [principal, raw] of Object.entries(input.principals)) {
    if (!principal.trim() || !record(raw) || !record(raw.tools))
      throw new Error("Invalid principal: " + principal);
    if (Object.keys(raw).some(k => k !== "tools")) throw new Error("Unsupported principal field");
    const tools = new Map<string, ToolRule>();
    for (const [name, rule] of Object.entries(raw.tools)) {
      if (!name.trim()) throw new Error("Tool name cannot be empty");
      tools.set(name, await compileRule(rule, principal + "." + name));
    }
    principals.set(principal, tools);
  }
  if (principals.size === 0) throw new Error("At least one principal is required");
  return { principals };
}

export async function loadPolicy(path: string): Promise<CompiledPolicy> {
  let parsed: unknown;
  try { parsed = JSON.parse(await readFile(path, "utf8")) as unknown; }
  catch { throw new Error("Could not read or parse policy JSON: " + path); }
  return compilePolicy(parsed);
}

export async function decide(policy: CompiledPolicy, principal: string, tool: string, args: unknown) {
  const rules = policy.principals.get(principal);
  if (!rules) return { allowed: false, reason: "principal_not_configured" };
  const rule = rules.get(tool);
  if (!rule) return { allowed: false, reason: "tool_not_allowlisted" };
  if (rule.effect === "deny") return { allowed: false, reason: "tool_explicitly_denied" };
  if (!record(args)) return { allowed: false, reason: "invalid_arguments" };
  if (rule.validate && !(await rule.validate(args)))
    return { allowed: false, reason: "arguments_out_of_scope" };
  if (rule.effect === "review") return { allowed: false, reason: "approval_required" };
  return { allowed: true, reason: "explicit_allow" };
}
