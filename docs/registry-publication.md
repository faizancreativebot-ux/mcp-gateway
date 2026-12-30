# Registry publication checklist

GitHub release tarballs are the supported installable distribution. The package remains private in package.json until npm namespace ownership, trusted publishing and public registry access have been verified.

For npm:
1. Verify the name mcp-permission-gateway is available or owned by the maintainer; consider a scoped package if not.
2. Enable MFA for the maintainer account, create the package through the approved npm process, and configure an npm trusted publisher restricted to this repository and release workflow.
3. Review package contents, licensing, provenance and npm dist-tag strategy. Remove the private safeguard only through a reviewed PR.
4. Test installing the published exact version in a clean environment.

For GHCR:
1. Verify the personal account's package settings and storage policy; new packages may be private by default.
2. Publish the reviewed, tested image from a workflow restricted to protected main with packages: write only in the publishing job, then make the package public in GitHub package settings if needed.
3. Verify unauthenticated pulls and image digest. Publish versioned tags, not a mutable latest tag for experimental releases.

Do not store registry passwords or personal access tokens in repository files. The above registry actions are not completed by the source release.
