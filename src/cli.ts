#!/usr/bin/env node
import process from "node:process";
import { start } from "./gateway.js";

function value(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv[i + 1];
}
async function main() {
  const argv = process.argv.slice(2);
  const separator = argv.indexOf("--");
  const gatewayArgs = separator < 0 ? argv : argv.slice(0, separator);
  if (gatewayArgs.includes("--help") || gatewayArgs.includes("-h")) {
    process.stderr.write("Usage: mcp-gateway --config policy.json --principal NAME -- COMMAND [ARGS...]\n");
    return;
  }
  if (separator < 0 || !argv[separator + 1]) throw new Error("Use -- before the upstream command");
  const config = value(gatewayArgs, "--config");
  const principal = value(gatewayArgs, "--principal");
  if (!config || !principal) throw new Error("--config and --principal are required");
  const command = argv[separator + 1]!;
  const args = argv.slice(separator + 2);
  const env: Record<string, string> = {};
  for (let i = 0; i < gatewayArgs.length; i++) {
    if (gatewayArgs[i] === "--pass-env") {
      const key = gatewayArgs[++i];
      if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] === undefined)
        throw new Error("Invalid or unset --pass-env variable");
      env[key] = process.env[key]!;
    }
  }
  const cwd = value(gatewayArgs, "--cwd");
  const gateway = await start({ config, principal, command, args, env, ...(cwd ? { cwd } : {}) });
  let closing: Promise<void> | undefined;
  const close = () => closing ??= gateway.close();
  process.stdin.once("end", () => { void close(); });
  process.stdin.once("close", () => { void close(); });
  process.once("SIGINT", () => { void close().finally(() => { process.exitCode = 130; }); });
  process.once("SIGTERM", () => { void close().finally(() => { process.exitCode = 143; }); });
}
main().catch(error => {
  process.stderr.write("mcp-gateway: " + (error instanceof Error ? error.message : "startup failed") + "\n");
  process.exitCode = 1;
});
