# Compatibility matrix

Only the actual SDK transports exercised in CI are verified. Configuration examples for other clients are not interoperability certification.

| Client | Transport | Status |
| --- | --- | --- |
| Bundled TypeScript MCP SDK 2.6.0 | stdio | Automated integration |
| Bundled TypeScript MCP SDK 2.6.0 | Streamable HTTP | Automated integration |
| Installed demo client | Streamable HTTP | Automated smoke test |
| Claude Desktop / Claude Code | stdio | Not yet tested |
| VS Code / GitHub Copilot | stdio or HTTP | Not yet tested |
| Cursor | stdio or HTTP | Not yet tested |
| Other remote MCP clients | HTTP | Not yet tested |

The gateway only implements selected tool methods; remote clients need custom Authorization headers or a compatible integration. No claim is made about OAuth discovery or full protocol coverage. For an initial host test, use a synthetic stdio upstream and a policy granting only read_note. Configure the host to run node with absolute paths to dist/src/cli.js, --config POLICY, --principal demo, --, node, and dist/src/demo-upstream.js. Verify discovery and direct denied calls using the host's tool inspection facilities if available; do not rely on whether an LLM happens to choose a tool. HTTP review requires compatible custom authentication and a local operator. Report host version, OS, protocol revision, auth setup, discovery, allowed and blocked calls and approval behavior in an issue using synthetic data.

See [onboarding](onboarding.md), [user guide](user-guide.md), and [remote control plane](remote-control-plane.md).
