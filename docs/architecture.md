# Architecture

Release 0.1 is a local stdio proxy between one MCP client and one upstream MCP server process.

The gateway owns two operations:

1. `tools/list`: expose only tools explicitly allowed for the configured principal.
2. `tools/call`: evaluate exact tool name and optional argument constraints before forwarding.

The upstream catalog is read at startup. Allowed tool definitions are passed through with their input and output schemas. Dynamic catalog updates are not supported in this release.

The policy defaults to deny. No wildcard matching, inherited roles, remote policy loading, or policy hot reload is included.

The principal is trusted launch configuration, not downstream authentication. The gateway does not sandbox the upstream process. Tool calls routed directly to the upstream bypass the gateway.
