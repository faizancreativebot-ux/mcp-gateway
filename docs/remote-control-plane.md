# Remote control plane (experimental)

The HTTP service binds only 127.0.0.1. It serves an authenticated MCP endpoint at /mcp and a browser control plane at /. For remote clients put a TLS reverse proxy in front of /mcp ONLY, rewrite Host to 127.0.0.1:8787, strip forwarded identity headers, require TLS, and do not publish the dashboard or /admin endpoints. There is no public listener by default. The stdio CLI remains supported; review rules cannot execute in stdio mode because there is no approver.

## Local setup

Build with npm install and npm run build. Generate a separate Ed25519 key for each agent with OpenSSL:

    openssl genpkey -algorithm ED25519 -out agent-private.pem
    openssl pkey -in agent-private.pem -pubout -out agent-public.pem
    openssl rand -base64 32

Keep the private key outside the repository. For the admin secret use a random base64url token, for example:

    node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"

Set MCP_GATEWAY_ADMIN_TOKEN in the service environment. Create service.local.json with the following shape (replace the public key placeholder with the entire public PEM, with JSON-escaped newlines):

    {"policy":"./examples/review-policy.json","audience":"my-gateway","identities":{"researcher":"PUBLIC_KEY_PEM"},"upstream":{"url":"https://your-mcp.example/mcp","tokenEnv":"UPSTREAM_TOKEN"},"port":8787}

For a local upstream replace upstream with {"command":"node","args":["/absolute/path/to/server.js"]}. Remote upstreams use Streamable HTTP and a separate optional static bearer credential. No OAuth discovery or token exchange is implemented.

    npm run serve -- service.local.json
    npm run token -- agent-private.pem researcher my-gateway

Configure an MCP HTTP client with the endpoint and Authorization: Bearer TOKEN (not the admin secret). The token is Ed25519 signed and valid for at most five minutes. A client must obtain a fresh token before expiry. The gateway never trusts MCP clientInfo or caller-chosen identity fields. These are reusable bearer tokens until expiry, not proof of possession on each request; protect them with TLS and keep keys separate. Removing a key requires restarting the service. The identity and policy configurations are administrator controlled.

Open http://127.0.0.1:8787/ locally and enter the admin token. Review requests show the exact arguments in memory for up to 20 seconds. Approval releases only that pending request, and denial, expiry, cancellation or service shutdown prevents dispatch. An approval does not permit future calls. Client timeouts must exceed the approval window. An upstream failure after dispatch may have an uncertain outcome; do not automatically retry.

The dashboard shows policy inventory, pending reviews and the latest 500 audit records. Audit records exclude arguments and results, are process-local, and are emitted to stderr. The operator must secure the pending queue because arguments may contain sensitive data. The dashboard is not a persistent audit store or a policy editor. The upstream credential is shared by this deployment; use separate deployments for separate upstream trust domains. This is not a sandbox, does not enforce upstream internal side effects, and cannot stop direct upstream access. Only tools/list and tools/call are proxied. Resource/prompt/task/notification forwarding is deliberately excluded. HTTP is stateless; arbitrary client compatibility has not yet been verified.
