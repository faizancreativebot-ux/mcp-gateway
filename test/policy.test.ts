import assert from "node:assert/strict";
import test from "node:test";
import { compilePolicy, decide } from "../src/policy.js";

const input = {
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
        },
        delete_file: "deny"
      }
    }
  }
};

test("exact allow and deny rules are enforced", async () => {
  const policy = await compilePolicy(input);
  assert.deepEqual(await decide(policy, "agent", "read_file", { path: "/workspace/a.txt" }), { allowed: true, reason: "explicit_allow" });
  assert.deepEqual(await decide(policy, "agent", "delete_file", {}), { allowed: false, reason: "tool_explicitly_denied" });
  assert.deepEqual(await decide(policy, "agent", "write_file", {}), { allowed: false, reason: "tool_not_allowlisted" });
  assert.deepEqual(await decide(policy, "unknown", "read_file", {}), { allowed: false, reason: "principal_not_configured" });
});

test("argument scope rejects traversal and nested paths", async () => {
  const policy = await compilePolicy(input);
  for (const path of ["/etc/passwd", "/workspace/../etc/passwd", "/workspace/private/a.txt", "/workspace/.hidden"]) {
    assert.deepEqual(await decide(policy, "agent", "read_file", { path }), { allowed: false, reason: "arguments_out_of_scope" });
  }
});

test("malformed policy fails at startup", async () => {
  await assert.rejects(() => compilePolicy({ version: 2, principals: {} }));
  await assert.rejects(() => compilePolicy({ version: 1, principals: {}, surprise: true }));
  await assert.rejects(() => compilePolicy({ version: 1, principals: { agent: { tools: { read: "maybe" } } } }));
});
