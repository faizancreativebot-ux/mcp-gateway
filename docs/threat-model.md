# Threat model

## Goal
Prevent an MCP client routed through this gateway from invoking tools not explicitly allowed for the configured principal. Optional JSON Schema constraints narrow arguments before forwarding.

## In scope
Exact tool allowlists, implicit default deny, explicit deny rules, argument schema validation, filtering tools/list, blocking direct tools/call requests, and metadata only audit records.

## Trust assumptions
The machine administrator controls the gateway command, policy file, and upstream process. The configured principal is trusted launch configuration, not an authenticated identity asserted by the downstream MCP client.

## Out of scope
Authentication of local processes or remote users, OS sandboxing, network egress control, resource and prompt authorization, human approvals, HTTP, multi tenant hosting, multiple upstream servers, prompt injection detection, and dynamic policy reload.

## Limitations
This gateway is not a sandbox. An allowed tool still runs with the upstream process operating system permissions. It only protects traffic routed through the gateway. A direct connection to the upstream server bypasses these checks. The tool catalog is read at startup and requires restart to refresh.
