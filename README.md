# MCP Permission Gateway

A local MCP stdio gateway that applies deterministic tool permissions before forwarding calls to one upstream MCP server.

**Default deny. Exact tool allowlists. Optional JSON Schema argument constraints. No LLM authorization decisions.**

## Local stdio mode (0.1 foundation)

One downstream stdio client, one upstream stdio server, exact per principal tool rules, default deny, optional JSON Schema argument constraints, filtered tool discovery, blocked direct calls, and metadata only JSON Lines audit events on stderr.

The local stdio mode does not provide cryptographic client identity or a human approval channel. Review rules fail closed in this mode.

The upstream tool catalog is read once at startup. Restart after changing policy or upstream tools.

## Requirements

Node.js 20 or later, npm, and an MCP server supporting stdio.

## Install and test

\`\`\`bash
npm install
npm run typecheck
npm test
\`\`\`

## Run

\`\`\`bash
node dist/src/cli.js --config ./examples/policy.json --principal desktop-agent -- /path/to/upstream-server arg1 arg2
\`\`\`

The \`--\` separator is required. The upstream command is launched without a shell. The MCP SDK supplies its documented safe default environment allowlist. Additional environment variables can be passed explicitly with repeated \`--pass-env NAME\` options.

## Policy

See [examples/policy.json](examples/policy.json). Rules match exact tool names. There are no wildcards. Missing rules are denied. An allow rule without an argument schema permits any argument object accepted by the upstream tool. When a schema is supplied, the gateway validates the complete argument object before forwarding.

## Host configuration example

\`\`\`json
{
  "mcpServers": {
    "workspace": {
      "command": "node",
      "args": [
        "/absolute/path/mcp-gateway/dist/src/cli.js",
        "--config",
        "/absolute/path/mcp-gateway/examples/policy.json",
        "--principal",
        "desktop-agent",
        "--",
        "npx",
        "-y",
        "@modelcontextprotocol/server-filesystem",
        "/workspace"
      ]
    }
  }
}
\`\`\`

Use absolute paths. Do not also expose the upstream server directly to clients that require these restrictions.

## Trust model and limitations

The principal is selected by administrator controlled launch configuration. It is not cryptographically authenticated by the downstream client. Anyone who can change the host configuration or launch the gateway with another principal may select another permission set.

This is a tool authorization boundary, not an OS sandbox. Allowed tools still run with the upstream process permissions and network access. Use OS permissions, containers, or another sandbox for filesystem and network isolation.

The gateway only protects traffic routed through it. Direct upstream access bypasses these checks.

See [the threat model](docs/threat-model.md) and [architecture](docs/architecture.md).

## Experimental HTTP control plane (0.2)

See [remote control plane setup](docs/remote-control-plane.md) for Ed25519 identity, remote Streamable HTTP MCP integration, one-time human approvals and the local management dashboard. No paid services are required. This is an unverified development implementation, not a production release.
