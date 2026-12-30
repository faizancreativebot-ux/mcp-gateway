# MCP Permission Gateway

Give AI agents access. Not authority.

MCP Permission Gateway is a self hosted, deterministic tool authorization layer for the Model Context Protocol. It filters tool discovery, validates arguments, and permits, rejects, or holds individual tool calls for human review. It does not require an LLM or paid cloud service.

**Status: developer preview (v0.3.2). Not a production security boundary.**

## Dashboard preview

![MCP Gateway dashboard showing the approval queue, policy inventory, policy simulator, identity editor and decision history](docs/assets/dashboard-preview.jpg)

*Actual dashboard captured from the v0.3.1 code with a local synthetic MCP server and demonstration data. No real credentials or customer data are shown. [View full resolution](docs/assets/dashboard-preview.jpg).*

## Start here

- [Setup wizard and operator control](docs/onboarding.md): fast local demo and advanced configuration.

- [Complete user guide](docs/user-guide.md): installation, first safe demo, policy, identity, dashboard, remote deployment and troubleshooting.
- [Remote control plane](docs/remote-control-plane.md): HTTP mode and security constraints.
- [Architecture](docs/architecture.md) and [threat model](docs/threat-model.md).
- [Contributing](CONTRIBUTING.md) and [security reporting](SECURITY.md).

## Install the developer preview

Download the attested npm tarball from the [GitHub releases](https://github.com/faizancreativebot-ux/mcp-gateway/releases) and install with npm install -g PATH_TO_TGZ --ignore-scripts. Run mcp-gateway-init gateway-demo, then follow the [local demo instructions](docs/onboarding.md). No npm registry account is needed to install the tarball.

See [compatibility](docs/compatibility.md), [audit checkpoints](docs/audit-checkpoints.md) and [distribution](docs/distribution.md).

## Build from source

Install Git and Node.js 22 or 24, then run:

```sh
git clone https://github.com/faizancreativebot-ux/mcp-gateway.git
cd mcp-gateway
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

The user guide walks through a synthetic MCP server and local dashboard without touching real files or external services. See the [distribution guide](docs/distribution.md) for the npm tarball and local Docker build. npm registry publication remains pending. The container release workflow includes GHCR distribution; confirm anonymous access before relying on it.

## Modes

| Capability | Local stdio | HTTP control plane |
| --- | --- | --- |
| Default deny and exact tool rules | Yes | Yes |
| JSON Schema argument constraints | Yes | Yes |
| Filtered discovery and audit events | Yes | Yes |
| Signed agent identity | No | Ed25519 bearer token |
| Human approval | Review fails closed | Yes |
| Dashboard | No | Local only |

HTTP mode supports up to 16 namespaced upstreams. Stdio supports one upstream. The catalog is captured at startup and checked before dispatch. An optional persistent control state enables revisioned policy and identity edits at runtime. Remote access requires a properly configured TLS reverse proxy exposing only the MCP endpoint. The gateway cannot prevent direct upstream access or substitute for OS permissions or sandboxing.

## License

[MIT](LICENSE). Third party dependencies retain their own licenses and notices.
