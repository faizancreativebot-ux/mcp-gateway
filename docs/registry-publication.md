# Registry publication

GitHub prerelease tarballs are already installable through npm without an npm account. The npm registry itself is not assumed to contain this project.

## npm bootstrap

1. Create or sign in to your npm account at https://www.npmjs.com/ and enable MFA. Never paste credentials into chat or commit them.
2. Check npm view mcp-permission-gateway --registry=https://registry.npmjs.org. A 404 is a name availability signal, not a reservation or proof of ownership.
3. Confirm the chosen package name and account with the maintainer before removing the private safeguard in package.json. If taken, select an owned scoped name. Publish a newly reviewed version from the authorized maintainer account, using a preview dist-tag. Set up trusted publishing for subsequent releases and restrict token publication. Do not modify an existing attested release archive and represent it as identical.
4. Verify clean registry installation, release identity, provenance, and the synthetic demo before advertising npm registry availability.

## GHCR

The release workflow publishes the exact tested image to ghcr.io/faizancreativebot-ux/mcp-gateway:VERSION using the repository's GitHub Actions token and attests its digest. Images are versioned, not published as latest. Check the package settings and make the package public if required. Verify an unauthenticated pull and use the digest for immutable installation. Currently the automated image targets Linux amd64. Docker on ARM hosts needs compatible emulation or a separately tested image.
