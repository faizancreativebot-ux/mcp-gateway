# MCP Permission Gateway

Deterministic, default deny tool authorization for MCP. Version 0.2 development preview adds human review, a local approval dashboard, HTTPS remote upstreams, and certificate authenticated HTTPS ingress. The local stdio path remains supported.

## Quick start

```bash
npm install
npm run build
npm test
node dist/src/cli.js --config examples/policy.json --principal desktop-agent -- /path/to/upstream-server
```

Use exact tool names and optional argument schemas. A missing rule denies access. A review rule requires an active operator decision on the exact request. See [v0.2 setup and limitations](docs/v0.2.md), [architecture](docs/architecture.md), and [threat model](docs/threat-model.md).

Development preview only. Passing traffic through this gateway does not sandbox the upstream or prevent direct upstream access. No license has yet been selected.
