# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.2.0] - 2027-01-01

### Added

- Keep multiple projects in the web editor. Open, rename, duplicate or delete
  a project, and save or open a `.wordwarp` file to move it between devices.
- Scrub the animation timeline and export the selected frame. Copy a PNG
  directly to the clipboard in supported browsers.
- Pin favourite styles, try Surprise Me and explore seven new looks.
- Edit perspective and path warps on the canvas and use alignment guides
  to position layers.

### Changed

- Existing files keep the same document format. Path warps, bevel lighting
  and gradients now render more accurately, so older designs can look
  different. Review them before re-exporting.
- High-resolution exports scale grain, scanlines and offsets with the artwork.
  Animated exports show progress and can be cancelled.

### Fixed

- Keep shadows, glows and artwork that extend beyond the canvas in cropped
  exports. Report unsupported exports instead of silently clipping text.
- Protect saved work when storage becomes unavailable, another tab edits
  the same project or a newer version of WordWarp saved a backup.
- Keep native recovery files when a save fails. Improve undo, touch gestures
  and access to controls on narrow screens.

## [0.1.0] - 2026-12-28

### Added

- An `.rpm` for Fedora and openSUSE, repacked from the Ubuntu package.
- Web editor: warped-text studio with envelope warps, editable effects,
  material/texture preset library, animation, seeded deterministic rendering,
  share URLs, and alpha-correct PNG/APNG/GIF export.
- PWA: offline service worker, manifest, configurable `VITE_BASE_PATH`
  (root for Docker, `/WordWarp/` for Pages, `./` for release archives).
- Native editors sharing the web semantic controls: macOS `.app`
  (`scripts/build-macos.sh`), Android debug APK
  (`scripts/build-android.sh`), and Ubuntu GTK4/WebKitGTK6 `.deb` +
  `.flatpak` packages (`scripts/build-linux.sh`, `scripts/build-flatpak.sh`).
- Docker Compose deployment (`compose.yaml`, `nginx.conf`, `Dockerfile`)
  with `./update.sh` for deployment hosts.
- CI: quality gate, browser/PWA matrix, native macOS/Android/Linux build
  and self-test jobs, and container verification; `release.yml` re-runs CI
  and publishes the portable archive, checksum, GHCR image, and GitHub
  Release for `v*` tags.
- `scripts/release.sh` over the shared lkm-release engine; README version
  marker kept in step.

[0.2.0]: https://github.com/L-K-M/WordWarp/releases/tag/v0.2.0
[0.1.0]: https://github.com/L-K-M/WordWarp/releases/tag/v0.1.0
