# MCP Permission Gateway: User guide

Version 0.2.0 | Developer preview

## 1. What this product does

The gateway sits between an MCP client and one upstream MCP server. It exposes only the tools a configured principal may use. For each tool call it checks the exact tool name, optional argument schema, and authorization rule before forwarding. HTTP mode also verifies an Ed25519 signed bearer token and supports an operator approval queue.

```text
MCP client -> identity (HTTP only) -> policy -> allow / review / deny
                                           -> approved call -> upstream
```

The gateway is not an AI model, MCP tool provider, sandbox, or hosted service. Direct upstream access must be restricted independently. An allowed tool can still perform unintended side effects within its own permissions. No paid API is needed for the synthetic demo.

## 2. Install

Install Git and Node.js 22 or 24 (the project CI targets these versions). npm is included with Node.js.

```sh
git clone https://github.com/faizancreativebot-ux/mcp-gateway.git
cd mcp-gateway
npm install --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

Run from the repository root. Source installation is the supported distribution method. No published npm package or Docker image is assumed. Dependency locking and independent production security assessment are outstanding.

## 3. Choose a mode

| Mode | When to use |
| --- | --- |
| Stdio | A local MCP host launches the gateway as a child process; no dashboard or cryptographic agent authentication. Review rules fail closed. |
| HTTP | A long running local service, signed identities, approvals, dashboard and optional remote MCP access via TLS proxy. |

Both modes enforce exact tool permissions. The upstream server is selected by the operator, not by the agent.

## 4. First safe demo: HTTP, dashboard and human approval

This demo uses the existing recording test fixture. It records synthetic tool calls to a local log rather than reading or writing the requested target files. Do not supply real customer data or credentials.

### A. Generate agent keys

From the repository root, on PowerShell or a POSIX terminal:

```sh
node --input-type=module -e "import {generateKeyPairSync} from 'node:crypto';import {writeFileSync} from 'node:fs';const k=generateKeyPairSync('ed25519');writeFileSync('agent-private.pem',k.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'});writeFileSync('agent-public.pem',k.publicKey.export({type:'spki',format:'pem'}),{flag:'wx'});"
```

Run once. Existing files are not overwritten. Restrict the private key with your OS permissions (on Windows use ACLs). Keep private keys outside the repository for real deployments. The gateway only requires the public key.

### B. Create the demo service config

```sh
node --input-type=module -e "import {readFileSync,writeFileSync} from 'node:fs';const config={policy:'./examples/review-policy.json',audience:'my-gateway',identities:{researcher:readFileSync('agent-public.pem','utf8')},upstream:{command:process.execPath,args:['dist/test/fixtures/recording-upstream.js','demo-executions.log']},port:8787};writeFileSync('service.local.json',JSON.stringify(config,null,2),{flag:'wx'});"
```

The example policy permits read_file, requires approval for write_file, and denies delete_file. The demo fixture advertises read_file and write_file only. Unadvertised or unlisted calls are rejected.

### C. Set a separate administrator token

PowerShell:

```powershell
$env:MCP_GATEWAY_ADMIN_TOKEN = node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
$env:MCP_GATEWAY_ADMIN_TOKEN
```

POSIX shell:

```sh
export MCP_GATEWAY_ADMIN_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"
printf '%s\n' "$MCP_GATEWAY_ADMIN_TOKEN"
```

Copy the displayed token locally to the browser login. Do not share it, screenshot it, commit it or paste it into a chat. A production secret should be stored with your deployment's secret management system.

### D. Run the gateway and open the dashboard

```sh
npm run serve -- service.local.json
```

Keep this terminal running. Open http://127.0.0.1:8787/ and enter the administrator token. The dashboard displays pending approvals, configured permissions, and recent decisions. The management interface is not a policy editor.

### E. Connect a synthetic MCP client

In a second terminal in the repository root, run:

```sh
node examples/demo-client.mjs
```

The script issues a short lived token from the local demo key, lists permitted tools, performs a synthetic read, then requests a synthetic write. Switch to the dashboard promptly and choose **Approve once** or **Deny** within 20 seconds. Run again to test the opposite choice. The script does not invoke a language model.

Expected behavior:

| Action | Expected |
| --- | --- |
| Discover tools | read_file and write_file visible |
| Read | Synthetic execution returned |
| Write pending | No upstream write until approval |
| Approve once | One synthetic write forwarded |
| Deny or let the request expire | Write blocked |
| Direct delete_file call | Rejected |

Inspect demo-executions.log to see which calls were actually forwarded. This synthetic fixture intentionally records arguments; real gateway audit events omit arguments and results. Delete the demo log if it contains data you do not wish to retain.

## 5. Define policies

Policy JSON has version 1 and a principals object. Tool names are exact and case sensitive. Missing tools deny by default. The upstream catalog is fixed until restart.

```json
{
  "version": 1,
  "principals": {
    "researcher": {
      "tools": {
        "read_file": {
          "effect": "allow",
          "arguments": {
            "type": "object",
            "properties": {
              "path": { "enum": ["/demo/report.txt"] }
            },
            "required": ["path"],
            "additionalProperties": false
          }
        },
        "write_file": "review",
        "delete_file": "deny"
      }
    }
  }
}
```

Use narrow argument constraints when supported. An unconstrained allow rule grants access to any arguments accepted by that upstream tool. String matching is not filesystem isolation: symlinks, server semantics and OS permissions require separate controls. Never expose a generic powerful tool as a shortcut around policy.

## 6. Connect a real MCP server and client

### Local stdio

Configure the MCP host to launch Node with the gateway CLI, then the approved upstream executable and arguments after the separator. Use absolute paths and create an appropriate policy for the real server. Example generic host configuration (replace placeholders; exact host configuration varies):

```json
{
  "mcpServers": {
    "controlled-tools": {
      "command": "node",
      "args": [
        "/absolute/path/mcp-gateway/dist/src/cli.js",
        "--config",
        "/absolute/path/policy.json",
        "--principal",
        "desktop-agent",
        "--",
        "/absolute/path/trusted-upstream",
        "argument"
      ]
    }
  }
}
```

The principal must exist in the policy. Additional explicitly selected environment variables can be passed with repeated --pass-env NAME before the separator. Do not expose the upstream directly to the same agent. Stdio principal selection is trusted launch configuration, not cryptographic authentication.

### HTTP

Register a separate Ed25519 public key for each agent under identities in the service configuration. Principal names must match policy entries. The agent generates its own signed bearer token:

```sh
node dist/src/token-cli.js agent-private.pem researcher my-gateway
```

Use a compatible Streamable HTTP MCP client with endpoint http://127.0.0.1:8787/mcp and an Authorization header of Bearer TOKEN. Replace TOKEN with the output, not the admin secret. Token validity is at most 5 minutes. Obtain fresh tokens as needed; tokens are reusable bearer credentials until expiry, not per request proof of possession.

A real upstream can be a trusted local command or a configured HTTPS MCP endpoint:

```json
{
  "url": "https://your-approved-server.example/mcp",
  "tokenEnv": "UPSTREAM_TOKEN"
}
```

Use this object for the upstream property in the service config. Set the named environment variable separately if needed. The gateway does not implement upstream OAuth discovery or dynamic OAuth token exchange. Choose only a trusted destination and keep its credentials separate.

## 7. Operating the dashboard

Connect with the separate administrator token. Pending requests include the principal, tool, arguments and expiration. Review the exact arguments before approving. Approval is single use; it never modifies the policy. Denial, timeout, cancellation or shutdown prevents dispatch. After dispatch, an upstream error may leave the execution outcome unknown; do not automatically retry.

The audit history holds up to 500 metadata events in memory and emits JSON Lines to stderr. It is not a durable or tamper evident audit store. The pending request arguments can contain sensitive information; only trusted operators should see them. Policy inventory is read only; edit the policy configuration and restart to change permissions.

## 8. Remote deployment

The service binds only 127.0.0.1. For remote agents, use a TLS reverse proxy exposing only /mcp. Rewrite Host to the configured loopback host and port, strip untrusted forwarded identity headers, and never expose the dashboard, /admin endpoints, or upstream directly. Keep the admin token and private keys protected. Follow [remote control plane](remote-control-plane.md) for requirements and have the deployment reviewed before use with sensitive systems.

One upstream connection and credential set are shared by the deployment. Use separate deployments for distinct trust domains. Removing a registered key or changing policies requires a restart. The HTTP implementation supports selected MCP methods only and arbitrary client compatibility has not been established.

## 9. Troubleshooting

| Symptom | Check |
| --- | --- |
| npm install fails | Node version, registry access and network settings. |
| Dashboard unavailable | Service running, config paths valid, port free and correct loopback URL. |
| 401 Unauthorized | Correct bearer token, audience, key, principal, expiry and separate admin credential. |
| 403 Invalid host or origin | Use exact 127.0.0.1 host and port; check proxy routing. |
| Tool missing | Exact upstream tool name, policy rule and configured principal. |
| Review never arrives | Use HTTP mode, check token lifetime and client request timeout. |
| Review expires | Decide within 20 seconds and keep the client request open. |
| Upstream error | Inspect metadata audit and upstream logs; do not blindly repeat side effects. |

Stop the local service with Ctrl+C. Remove the demo key files, local config and log when no longer needed, and unset the admin token in your shell.

## 10. Known limitations and support

Developer preview only. No sandbox, dynamic policy editor, persistent audit storage, generic OAuth, automatic token refresh or multi upstream routing. Automated tests are not an independent security assessment. Do not deploy as the only protection for production systems.

Read the [threat model](threat-model.md), [security policy](../SECURITY.md) and [contribution guide](../CONTRIBUTING.md). Report ordinary bugs through GitHub issues without secrets or customer data. Report suspected vulnerabilities privately.

Licensed under [MIT](../LICENSE).
