#!/usr/bin/env node
import process from "node:process";
import { start, type Options } from "./gateway.js";

function port(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error("Invalid port");
  return n;
}
async function main() {
  const argv = process.argv.slice(2);
  const separator = argv.indexOf("--");
  const flags = separator < 0 ? argv : argv.slice(0,separator);
  if (flags.includes("--help")) {
    process.stderr.write("Usage: mcp-gateway --config FILE --principal NAME [--admin-port PORT] [--upstream-url HTTPS_URL | -- COMMAND ARGS...] [--listen-port PORT --authority HOST:PORT --tls-key FILE --tls-cert FILE --tls-ca FILE --client-fingerprint SHA256]\n");
    return;
  }
  const values = new Map<string,string>();
  const env: Record<string,string> = Object.create(null);
  const accepted = new Set(["--config","--principal","--cwd","--upstream-url","--admin-port","--listen-port","--listen-host","--authority","--tls-key","--tls-cert","--tls-ca","--client-fingerprint","--pass-env"]);
  for (let i=0;i<flags.length;i+=2) {
    const flag=flags[i]!, value=flags[i+1];
    if (!accepted.has(flag) || !value || value.startsWith("--")) throw new Error("Invalid command option");
    if (flag === "--pass-env") {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value) || ["MCP_GATEWAY_ADMIN_TOKEN","MCP_GATEWAY_UPSTREAM_TOKEN"].includes(value) || process.env[value] === undefined)
        throw new Error("Invalid environment variable");
      env[value]=process.env[value]!;
    } else {
      if(values.has(flag)) throw new Error("Duplicate option");
      values.set(flag,value);
    }
  }
  const required = (flag:string) => { const v=values.get(flag);if(!v)throw new Error("Missing option "+flag);return v; };
  const options: Options={config:required("--config"),principal:required("--principal"),args:[],env};
  if(separator>=0){options.command=argv[separator+1]!;if(!options.command)throw new Error("Missing upstream command");options.args=argv.slice(separator+2);}
  if(values.has("--cwd"))options.cwd=required("--cwd");
  if(values.has("--upstream-url")) {
    options.upstreamUrl=required("--upstream-url");
    if(process.env.MCP_GATEWAY_UPSTREAM_TOKEN)options.upstreamToken=process.env.MCP_GATEWAY_UPSTREAM_TOKEN;
  }
  if(values.has("--admin-port"))options.admin={port:port(required("--admin-port")),token:process.env.MCP_GATEWAY_ADMIN_TOKEN??""};
  if(values.has("--listen-port")) options.remote={
    host:values.get("--listen-host")??"127.0.0.1",port:port(required("--listen-port")),authority:required("--authority"),
    key:required("--tls-key"),cert:required("--tls-cert"),ca:required("--tls-ca"),fingerprint:required("--client-fingerprint")
  };
  else if(["--listen-host","--authority","--tls-key","--tls-cert","--tls-ca","--client-fingerprint"].some(f=>values.has(f))) throw new Error("TLS options require --listen-port");
  const gateway=await start(options);
  const close=()=>{void gateway.close();};
  if(!options.remote){process.stdin.once("end",close);process.stdin.once("close",close);}
  process.once("SIGINT",()=>{close();process.exitCode=130;});
  process.once("SIGTERM",()=>{close();process.exitCode=143;});
}
main().catch(()=>{process.stderr.write("mcp-gateway: startup failed; check configuration, credentials and upstream availability\n");process.exitCode=1;});
