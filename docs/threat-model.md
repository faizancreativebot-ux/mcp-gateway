# Threat model

## Scope

The gateway enforces per-principal tool allowlists on traffic routed through it. Rules can explicitly deny tools or narrow arguments with JSON Schema. The gateway filters discovery and checks every dispatch. Audit events contain decision metadata and exclude tool arguments and results.

The machine administrator controls the gateway command, initial policy, keys, state paths and upstream configuration. Run the gateway and upstream with appropriate OS permissions. A client that can reach the upstream directly can bypass the gateway. Tool authorization does not sandbox the upstream or make its behavior trustworthy.

## Stdio mode

Stdio uses the principal selected at launch. It does not authenticate the downstream operating-system process. Review-only tools are unavailable in this mode. Stdio does not provide HTTP administration, runtime policy changes or a persistent audit journal.

## HTTP mode

The service binds to 127.0.0.1 and verifies a short-lived signed Ed25519 bearer token on each MCP request. A separate administrator token gates the dashboard APIs. Expose only /mcp if a TLS reverse proxy is needed. Pending arguments and operator credentials require local filesystem and browser protection.

When stateFile is configured, administrators can change policy and registered public keys without a restart. Changes cancel outstanding authorizations associated with the previous configuration. An operation already dispatched upstream can still execute. Approvals apply once to the original request, remain in memory, and can expire, be denied or be cancelled. A captured agent bearer token is replayable while it remains valid and its signing key is registered.

When auditFile is configured, a keyed journal persists and validates the recorded chain. Protect its key and files separately. Detecting rollback or deletion of the entire journal or its tail requires an external trusted checkpoint. A stale writer lock after an abrupt stop requires operator recovery.

The gateway checks upstream tool metadata before dispatch. A tool can retain the same metadata while its behavior changes. Tool inventory changes require restart. The gateway does not provide operating-system sandboxing, network egress control, OAuth integration, prompt-injection detection, or general authorization for MCP resources and prompts.
