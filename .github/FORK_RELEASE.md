# Desktop Relay fork releases

`fix/desktop-relay-pairing-328` builds on the upstream `v1.4.328` tag. Installed desktop clients accept Relay invitations through **Settings → Remote hosts → Add server**. To share an installed desktop, sign the host in to Orca Cloud, choose **Relay** when creating the access link, and give each client a fresh link. The regular local and LAN sharing choices do not request a cloud invite. Relay account requirements, host identity checks, device grants and revocation still apply.

The support switch `ORCA_DISABLE_REMOTE_RUNTIME_ONE_LINK=1` disables the Relay link. Developer builds retain `ORCA_TEST_RUNTIME_RELAY_PAIRING` and `ORCA_TEST_REMOTE_RUNTIME_ONE_LINK`. The resume credential for this desktop pairing is still in memory: a restarted client may need to pair again.

## Personal releases (default for desktop Relay)

Use the same numeric `v1.4.328NN` tag for either release mode. Set the repository Actions **variable** `ORCA_FORK_RELEASE_MODE` to `personal` to select manual downloads. The tag never carries a channel suffix. On `fix/desktop-relay-pairing-328`, set `package.json` to the next version (e.g. `1.4.32802`), run `pnpm check:changed`, push the commit, and wait for **Fork CI** on that commit. Tag that exact commit `v1.4.32802` and push the tag. Never move or reuse a tag.

**Personal Relay installers** checks the tag, app version, release branch and Fork CI, then publishes the unsigned Windows x64 installer and its checksum. This personal desktop build does not bundle the full multi-platform SSH server template. It uses no macOS runner. Build the Apple Silicon DMG separately and upload it to the same release. If a release already exists, the workflow adds only its own new assets without replacing files or changing release metadata. Newly created prereleases do not become Latest and contain no automatic update manifests.

## Cut a signed version

1. For a new numeric version, unset `ORCA_FORK_RELEASE_MODE` or set it to `signed`. Missing credentials never cause an automatic switch to personal mode. Update `package.json` on the release branch. Run `pnpm check:changed --base=refs/tags/v1.4.328` and push the branch. Wait for **Fork CI**.
2. In the fork's **Settings → Secrets and variables → Actions**, configure these repository secrets. Never put their values in this repository, workflow logs or chat:
   - `MAC_CERTS` (base64 Developer ID Application PKCS#12) and `MAC_CERTS_PASSWORD`.
   - `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` for that team's notarization account.
   - `WINDOWS_CSC_LINK` (base64 Authenticode PKCS#12), `WINDOWS_CSC_KEY_PASSWORD` and `ORCA_WINDOWS_PUBLISHER_NAME` (certificate subject common name).
3. Push the matching, immutable `v1.4.328NN` tag on that branch. **Fork Release** stops before allocating the build matrix if credentials are missing. After configuring them, rerun the failed run rather than replacing its tag. An upstream source tag or an unrelated branch is not a fork release.
4. The workflow builds fresh x64 and arm64 macOS DMG/ZIP, Windows installers and Linux AppImage/DEB/RPM. It also builds the Node/Bun Linux server archives and installer, standalone runtimes, Mac daemon helpers, updater manifests, blockmaps, checksums and source maps from the pinned commit. No official binary is relabeled. The release stays unpublished until required assets and their manifests pass verification.

The Windows updater checks the fork's configured publisher. macOS requires the fork's Developer ID and notarization. Keep the identities consistent between releases. Publication deliberately does not replace the repository's global Latest release: select the desired update track explicitly when other fork version lines coexist.
