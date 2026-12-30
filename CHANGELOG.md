# Changelog

## 0.3.1 | Distribution and validation preview

- Pin updated GitHub Actions revisions; retain the tested Node 22/24 and TypeScript 5.9 baseline.
- Publish the tested Linux amd64 image to GHCR and attest its digest; anonymous visibility requires confirmation.
- Validate packaged onboarding on Windows and exercise concurrent HTTP requests with persistent audit.
- Verify independently retained audit checkpoints at startup.
- Add a static project landing page, issue templates and clearer installation documentation.
- npm registry ownership, actual desktop host interoperability, external security review and distributed operation remain pending.

## 0.3.0 | Operator control preview

- Revisioned policy and identity state, preview, simulation, and cancellation on policy changes.
- Optional local HMAC chained journal and namespaced multiple upstream routing.
- Tool definition verification before dispatch.
- Setup wizard, synthetic demo and refreshable signed client requests.
- Policy engine benchmark harness and regression tests.
- No production certification, registry publication, or independent client interoperability claim.

## 0.2.2 | Security and reproducibility preview

- Commit the generated dependency lock and use npm ci.
- Pin action revisions and the Docker base image digest.
- Add npm vulnerability gating, CodeQL, Dependabot, SBOM and build provenance.
- Exercise installed package HTTP authorization and Docker stdio authorization, with Windows CI.
- Registry publication, independent review, secret scanning configuration and advanced control-plane features remain separate work.

## 0.2.1 | Developer preview

- Refined dashboard with navigation, approval controls, policy inventory and decision filtering.
- MIT license, installation documentation, contribution workflow and synthetic demo.
- Expanded security regression checks.
- Buildable Docker image and installable npm tarball.
- Signed Ed25519 agent identities, one time human approvals, remote MCP integration and deterministic default deny authorization.

Known limitations: one upstream per deployment; approval queue and audit history are in memory; no sandbox or independent security assessment; no registry publication.
