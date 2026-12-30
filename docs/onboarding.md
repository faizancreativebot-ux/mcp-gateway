# Local setup wizard

Developer preview. Use a trusted local machine. Install from the source tree with npm ci and npm run build, or install the GitHub release tarball.

Run node dist/src/setup-cli.js gateway-demo (or mcp-gateway-init gateway-demo after installing the tarball). It creates a new directory with synthetic policy, keys, admin token, audit key and service configuration. Existing directories are never overwritten. Keep these files private; on Windows set appropriate ACLs.

PowerShell from the repository root:

    $env:MCP_GATEWAY_ADMIN_TOKEN = Get-Content gateway-demo/admin-token.txt -Raw
    $env:MCP_GATEWAY_AUDIT_KEY = Get-Content gateway-demo/audit-key.txt -Raw
    node dist/src/service-cli.js gateway-demo/service.json

POSIX shell:

    export MCP_GATEWAY_ADMIN_TOKEN="$(cat gateway-demo/admin-token.txt)"
    export MCP_GATEWAY_AUDIT_KEY="$(cat gateway-demo/audit-key.txt)"
    node dist/src/service-cli.js gateway-demo/service.json

Open http://127.0.0.1:8787 and enter the administrator token locally. In a second terminal run node dist/src/demo-cli.js gateway-demo (or mcp-gateway-demo gateway-demo). Approve or deny the synthetic write. No real files or external services are changed by the demo tools.

The installed CLI equivalents are mcp-gateway-init, mcp-gateway-serve and mcp-gateway-demo. The refreshing-client export signs short lived tokens for a fixed endpoint without retrying operations. A stolen bearer token remains valid until expiry or key revocation. Other clients need their own token provisioning integration.

## Operator control

Optional stateFile enables persisted policy and public key editing. The saved file supersedes initial policy and identities after first launch. Preview changes in the dashboard, then confirm. Revision checks reject conflicting edits. Every commit cancels pending authorization snapshots, even when unrelated to the changed principal. Revocation prevents new requests and cancels waiting requests; an already dispatched upstream operation cannot be undone.

Optional auditFile requires MCP_GATEWAY_AUDIT_KEY (32 random bytes encoded as base64url). The local HMAC chained journal is checked at startup and synced before dispatch. It fails closed on write errors and caps at 64 MiB. The dashboard retains the latest 500 records. Protect the key, journal, and state directory. This is single writer storage, not distributed or immutable storage. External checkpoints are necessary to detect deletion or rollback of the entire journal or its tail. A process with the key can forge records. Stale lock files after a crash require operator recovery; never remove a lock while the owning process is alive.

Configure either upstream (legacy exact names) or upstreams (1 to 16 named entries). For example upstreams: {"files":{"command":"node","args":["/trusted/server.js"]}} exposes files__TOOL. Authorize exact exposed names. Every dispatch refreshes the relevant tool definition and blocks detected changes until restart. A malicious upstream can still change behavior without changing its description; the check does not remove the race between validation and execution.

Simulation evaluates policy without dispatch or approvals; it is not a live upstream integrity test. Impact preview reports changed rules and identity changes. It does not predict arbitrary side effects.

## Compatibility and performance

CI exercises the SDK client over stdio and HTTP using synthetic tools, Windows and Linux. Other MCP hosts are not verified. A production TLS proxy remains required for remote use. Run npm run benchmark to measure the local policy engine only, excluding network, journal, approval and upstream latency. Do not interpret this as end to end throughput.
