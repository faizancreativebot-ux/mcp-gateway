import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const upstream = fileURLToPath(new URL("./fixtures/fake-upstream.js", import.meta.url));

test("gateway filters discovery and blocks unauthorized calls", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mcp-gateway-"));
  const config = join(dir, "policy.json");
  await writeFile(config, JSON.stringify({
    version: 1,
    principals: {
      agent: {
        tools: {
          read_file: {
            effect: "allow",
            arguments: {
              type: "object",
              properties: { path: { type: "string", pattern: "^/workspace/[^./\\\\][^/\\\\]*$" } },
              required: ["path"],
              additionalProperties: false
            }
          }
        }
      }
    }
  }));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "--config", config, "--principal", "agent", "--", process.execPath, upstream],
    stderr: "pipe"
  });
  let stderr = "";
  transport.stderr?.on("data", chunk => { stderr += String(chunk); });
  const client = new Client({ name: "gateway-test", version: "1.0.0" });
  try {
    await client.connect(transport);
    const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
    assert.equal(client.getServerVersion()?.version, version);
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map(tool => tool.name), ["read_file"]);
    const ok = await client.callTool({ name: "read_file", arguments: { path: "/workspace/report.txt" } });
    assert.equal(ok.isError, undefined);
    assert.match(String(ok.content[0]?.type === "text" ? ok.content[0].text : ""), /EXECUTED read_file/);
    const traversal = await client.callTool({ name: "read_file", arguments: { path: "/workspace/../etc/passwd" } });
    assert.equal(traversal.isError, true);
    const hidden = await client.callTool({ name: "write_file", arguments: { path: "/workspace/report.txt", content: "no" } });
    assert.equal(hidden.isError, true);
  } finally {
    await client.close().catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
  assert.match(stderr, /tool_decision/);
  assert.ok(!stderr.includes("/workspace/report.txt"), "audit must not include arguments");
});


test("stdio gateway forwards help and config flags to its upstream", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mcp-gateway-argv-"));
  const config = join(dir, "policy.json");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "--config", config, "--principal", "agent", "--", process.execPath,
      upstream, "--help", "--config", "upstream.json"],
    stderr: "pipe"
  });
  const client = new Client({ name: "gateway-argv-test", version: "1" });
  try {
    await writeFile(config, JSON.stringify({
      version: 1,
      principals: { agent: { tools: { read_file: "allow" } } }
    }));
    await client.connect(transport, { timeout: 5000 });
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ["read_file"]);
  } finally {
    await client.close().catch(() => undefined);
    await rm(config, { force: true });
    await rm(dir, { force: true, recursive: true });
  }
});
