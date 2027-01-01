# CI/CD

Every WordWarp workflow follows the same contract: least-privilege permissions, explicit concurrency,
timeouts on every job, immutable third-party action commits, locked npm installs, and no persisted
checkout credentials.

The Apple silicon and Intel jobs run for releases, manual runs and changes to the Mac
host, shared source, assets, dependencies, build configuration, native test fixtures or
CI and release workflows. On PRs and pushes to `main`, the quality job checks the diff
against the base commit. Both jobs run if the base is unavailable. To request them on
any branch, run `gh workflow run ci.yml --ref <branch>`.

## Workflows

### `ci.yml`

- Triggers for every PR, pushes to `main`, manual dispatch, and `workflow_call` from releases.
- Cancels superseded PR runs only. A `main` or tag result is preserved for diagnosis and release gates.
- `quality` runs `npm ci` and `npm run check`, then uploads the generated `dist/` for seven days.
- `browser` tests the Pages build under `/WordWarp/` in desktop Chromium, mobile Chromium, and mobile
  WebKit, and separately tests the portable `./` release build in Chromium. Reports are always
  uploaded; traces and screenshots are retained on failure. The Pages job also builds the isolated
  native bundle and tests both bridge transports in Chromium and WebKit, independently of the web
  base path. Native reports and traces have their own subdirectories.
- `native-macos` builds ad-hoc-signed Apple silicon and Intel apps on `macos-15` and `macos-15-intel`.
  Each job verifies the executable architecture and signature, runs the actual WKWebView self-test
  including an Android-saved document fixture, and checksums the installable app archive.
- `native-android` uses Java 17, Android SDK 37 and build tools 37.0.0 on Ubuntu 24.04. It builds the
  debug APK, runs Android lint, compiles instrumentation tests, verifies the APK signature, and
  checksums the APK. Device/emulator instrumentation execution is a separate local check.
- `native-linux` builds the architecture-independent `.deb` on Ubuntu 24.04, installs it through
  apt, checks the recovery coordinator, and runs the installed GTK4/WebKitGTK editor under Xvfb.
  Recovery checks cover selected-layer drafts, acknowledgement order, and Discard on close.
  The self-test covers native editing,
  compact stack headers, document save/open and recovery, and PNG/APNG/GIF export. Software-rendering
  environment variables apply only to this headless test. The package is checksummed afterward.
- `native-rpm` repacks that `.deb` with `scripts/build-rpm.sh` and `rpm/wordwarp.spec`, installs the
  `.rpm` in clean Fedora and openSUSE Tumbleweed containers (`scripts/test-rpm.sh`), and loads the
  GTK, libadwaita, WebKitGTK and cairo bindings the editor imports. A tag release attaches it.
- `native-flatpak` builds the Flatpak bundle, checks its license notices, and starts it on a virtual
  screen (`scripts/test-flatpak.sh`). A tag release attaches it.
- `container` builds and starts Compose, verifies SPA fallback, manifest media type, service-worker
  cache headers, the served license notices, and the image's base-package notices, then always tears
  the service down.
- Diagnostic build/report/screenshot uploads use `continue-on-error`; missing diagnostic storage does
  not change a test result. Native package uploads are strict because the downloadable packages and
  checksums are CI deliverables. Native packages are retained for 14 days; diagnostic evidence for
  seven days. `release.yml` also keeps its publication artifact upload strict.
- Permissions are `contents: read`; PR code receives no secrets and cannot publish.

Web/native renderer builds generate offline license pages and full notices from the
locked npm packages, and verify bundled font hashes against their recorded provenance.
Missing or unreviewed licenses fail the build. The PWA offline test also opens the
license page. Android packaging verifies the reviewed Maven artifact inventory and
preserves upstream and embedded notices. All native packages include these notices;
Ubuntu also installs `/usr/share/doc/wordwarp/copyright`. The Docker image adds
`/usr/share/doc/wordwarp/OS-Packages.txt` for its nginx and Alpine packages, written by
`scripts/os-packages.sh`. CI checks the notice files inside the built site, each native
package, and the image.

Local web/bridge/container checks:

```bash
scripts/check.sh --install-browsers
docker compose up --build --detach --wait
docker compose down --volumes
```

Native SDK builds and actual host self-tests run separately on their supported platforms; see
[native verification](native/README.md#verification). No single host is assumed to supply all three
native SDKs. CI artifact names include the tested SHA and, except for the native packages, the run
attempt so reruns remain identifiable. The Fedora job and the release take the newest native package
of each name, whichever attempt built it.

Deployment hosts use `./update.sh [branch]` to fast-forward source, rebuild before replacement, wait
for the production health check, prune dangling images, and print final Compose status.

### `pages.yml`

- Runs after a successful `CI` workflow for a `main` push.
- The build job is disabled unless the repository variable `WORDWARP_PAGES_ENABLED` equals `true`.
- A read-only preflight compares the tested SHA to the current `main` head; stale or rerun older CI
  results cannot roll the site back.
- Checks out the exact current SHA proved by CI, builds with `VITE_BASE_PATH=/WordWarp/`, verifies the PWA
  files, uploads the official Pages artifact, and deploys through the `github-pages` environment.
- Pages deployment is opt-in. Enable Settings -> Pages -> GitHub Actions, then set
  `WORDWARP_PAGES_ENABLED=true` when deployment is wanted.

### `release.yml`

- A pushed `v*` tag starts the workflow; malformed tags fail the SemVer gate.
- The tag must match `package.json`, both lockfile version locations, and a commit in `main` history.
- The reusable CI workflow re-proves source, browser behavior, all native packages, and the container
  at the tagged SHA.
- The static package job builds with relative URLs, checks the license notices in the site and the
  archive, and uploads `wordwarp-vX.Y.Z.tar.gz` plus a SHA-256 checksum using a read-only token.
- One `release`-environment-gated publisher receives `contents: write` and `packages: write`, publishes
  the immutable full-version `ghcr.io/l-k-m/wordwarp` image for `linux/amd64` and `linux/arm64` after
  checking the notices in a locally loaded build, then creates the GitHub Release. Release runs are
  globally serialized and never cancelled.
- The publisher attaches the native packages of the same CI run (`.deb`, `.rpm`, `.flatpak`, Mac zips
  and debug-signed APK) with their checksums. The
  [native publication proposal](native/RELEASE-PROPOSAL.md) lists what it does not do yet: versioned
  names and signing labels.

On macOS, use `scripts/release.sh X.Y.Z --push`; do not create release tags manually. The shared
engine uses BSD `sed`, so the wrapper refuses mutating release commands on GNU/Linux before changing
files. `scripts/release.sh --check` works on either platform.

### `zai-code-review.yml`

- Triggers on opened, reopened, synchronized, and ready non-draft pull requests.
- Runs automatically for same-repository branches. Forks are deliberately excluded because
  `pull_request_target` exposes `ZAI_API_KEY` and a write-capable PR token.
- The workflow never checks out or executes PR code. The action is pinned to the immutable `v0.0.9`
  commit and reads the diff through the API.
- Lockfiles and generated output are excluded; review input is bounded to 120,000 diff characters.
- If `ZAI_API_KEY` is missing, the workflow records a green explanatory skip.

## Secrets and variables

| Name | Kind | Purpose |
| --- | --- | --- |
| `ZAI_API_KEY` | repository secret | GLM 5.2 review API key |
| `WORDWARP_PAGES_ENABLED` | repository variable | Set to `true` only after Pages is eligible and enabled |

GHCR and GitHub Releases use the built-in `GITHUB_TOKEN`; no deployment token is required. No
`VITE_*` value may contain a secret because Vite embeds it in public JavaScript.

## Dependabot and repository settings

Dependabot checks npm, GitHub Actions, Docker and the Android Gradle dependencies weekly. Enable
the dependency graph, vulnerability alerts, and security updates in repository settings. When the
repository plan permits protection, require every CI job on `main`; do not require external GLM review.

The first GHCR package normally inherits private visibility. Make it public separately if anonymous
pulls are desired. The `release` and `github-pages` environments may be protected with reviewer rules.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| GLM job is skipped | Draft or fork PR. The old `glm-review` label gate no longer exists. |
| GLM job times out | Z.ai is slow or unavailable; retry after checking service/model access. |
| Pages workflow is skipped | `WORDWARP_PAGES_ENABLED` is not `true`, or a newer `main` commit superseded the tested SHA. |
| Pages configuration fails | Enable GitHub Actions as the Pages source and verify plan/private-repo eligibility. |
| Browser test works at `/` but not Pages | Preserve `VITE_BASE_PATH`; run `VITE_BASE_PATH=/WordWarp/ npm run test:e2e`. |
| Native bridge tests inherit the web base path | Keep `vite.native.config.ts` on both the build and preview commands. |
| Ubuntu app fails in a headless test | Use the packaged runtime dependencies, D-Bus/Xvfb, and CI's software-rendering environment. |
| New Android CI APK will not update an older install | CI debug signing keys can differ between runners. Save documents before uninstalling the old debug build. |
| Native package is missing from a GitHub Release | The publisher job attaches the native packages of the same CI run and refuses to publish without them, so the Release was not created. Read that job's log. The packages of a passed `native-*` job stay downloadable for 14 days. |
| Release version gate fails | Re-cut with `scripts/release.sh`; tag, package, lockfile, and main history must agree. |
| Container PWA does not update | Preserve no-cache headers for `/sw.js`, `/manifest.webmanifest`, and HTML. |
