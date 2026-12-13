# Cortex

The app is `src/`: plain HTML, CSS and JavaScript, no build step. `npm test` runs the checks.

**Site and phone.** A push to `main` publishes `src/` on GitHub Pages (`.github/workflows/pages.yml`).

**Windows.** `npm run installer` makes `src-tauri/target/release/bundle/nsis/Cortex_<version>_x64-setup.exe` (Tauri 2, for the current user, no administrator). `scripts/stage.mjs` copies `src/` into `dist/`, which goes inside the program; do not edit `dist/`.

- The installed program follows the site by itself: it compares its `version.json` with the published one, downloads what changed, checks every sha256 and opens it (`src-tauri/src/live.rs`, `src/js/core/updates.js`). A version that does not start twice in a row is set aside.
- A new installer is needed only for changes in `src-tauri/`: raise `version` in `tauri.conf.json` and `Cargo.toml`, then `git tag v1.0.1` and push the tag. `.github/workflows/windows.yml` builds it and creates the release; the program says when there is one.
- The data is in `%LOCALAPPDATA%\com.donat.tracker-widget`. The identifier must not change, or Cortex opens empty.
