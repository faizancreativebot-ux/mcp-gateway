# Contributing to MCP Permission Gateway

Thank you for helping improve the gateway. The public default branch, main, is the integration and release branch. Outside contributors should not request direct write access. Use a personal fork and a pull request.

## Workflow

1. For substantial work, open a GitHub issue to agree on scope. Do not post vulnerabilities publicly.
2. Fork the repository using GitHub.
3. Clone your fork and create a focused branch from current upstream main.
4. Make changes with tests and documentation.
5. Run installation, type checking and tests.
6. Push the branch to your fork and open a pull request targeting main in the original repository.
7. Address maintainer feedback. A maintainer reviews and merges accepted changes.

```sh
git clone https://github.com/YOUR-USERNAME/mcp-gateway.git
cd mcp-gateway
git remote add upstream https://github.com/faizancreativebot-ux/mcp-gateway.git
git fetch upstream
git switch -c feature/my-change upstream/main
npm install --ignore-scripts --no-audit --no-fund
npm run typecheck
npm test
git push -u origin feature/my-change
```

## Review criteria

- Preserve default deny and authorization before dispatch.
- Never trust agent supplied identity, approval state or policy changes.
- Do not log credentials, raw arguments or results in gateway audit records.
- Keep tests reproducible using synthetic fixtures, not live services or secrets.
- Add regression coverage for behavior changes and update the threat model when the trust boundary changes.
- Do not add paid dependencies, telemetry, or external services without agreement.
- Keep changes focused and include a clear test plan.

Maintainers should require successful Node.js 22 and 24 CI runs before merging and review the diff for security regressions. Branch protection is a repository setting; this document does not enable it.

## Licensing and security

By submitting a contribution intended for inclusion, you agree that your contribution is licensed under the project's MIT license and confirm you have the right to submit it. Retain required notices and identify third party code. See [LICENSE](LICENSE).

Never submit private keys, tokens, sensitive logs, or company owned code without permission. Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
