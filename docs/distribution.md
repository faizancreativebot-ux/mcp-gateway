# Distribution and release guide

This is an MIT licensed developer preview, not a production security boundary.

## Source installation

Use Node.js 22 or 24 and Git. Follow the [user guide](user-guide.md) for a complete synthetic demo.

## npm tarball

The release workflow builds the compiled npm tarball and checks the CLI using a temporary installation. The package remains private in package.json until the maintainer verifies ownership and availability of the npm registry name. This prevents accidental publication.

Download the .tgz from the matching GitHub prerelease, or build it locally:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run pack
npm install -g ./mcp-permission-gateway-0.3.2.tgz --ignore-scripts
mcp-permission-gateway --help
```

The npm commands mcp-gateway-serve and mcp-gateway-token are also available. Use absolute paths to your policy and service files. The installed setup wizard can run a synthetic local demo without a source checkout: see [onboarding](onboarding.md).

## Docker

The Dockerfile builds and tests the gateway, then runs it as an unprivileged user. It does not embed credentials or copy your local configuration. Build locally:

```sh
docker build -t mcp-permission-gateway:0.3.2 .
docker run --rm mcp-permission-gateway:0.3.2 --help
```

The default entrypoint is the stdio CLI. The runtime image includes Node.js. Install upstream dependencies during your own image build if needed, then invoke the upstream directly. npm, npx, and Yarn are available only in the gateway build stage. Mount the policy read only and use a trusted upstream executable available inside the container. Use an isolated network when practical. Do not mount Docker's socket, your home directory, or broad host credentials into the container. The dashboard service binds to container loopback and is not exposed by port publishing; use the source HTTP installation for the dashboard. Do not use the image as a sandbox or as a replacement for upstream permission isolation.

## GitHub prerelease

The release workflow runs only on trusted main after the changelog changes (or manual dispatch from main). It builds, tests, and checks package and image usability before creating a prerelease and attaching the npm tarball and its SHA256 checksum. The workflow also uploads the tested Linux amd64 container to GitHub Container Registry under a version tag, and attests its digest. Package visibility must be confirmed by a maintainer; until then use the local Docker build. npm registry publication still requires account and namespace authorization. See [Releases](https://github.com/faizancreativebot-ux/mcp-gateway/releases).

## Security limitations

All the limitations in the threat model remain. The image and package are developer previews. Automated testing is not a third party security assessment. Source and container builds use a committed dependency lock and immutable base image digest. Installing the tarball may still resolve transitive dependencies independently. Release assets include an SBOM and GitHub build provenance; verify with gh attestation verify FILE --repo faizancreativebot-ux/mcp-gateway.
