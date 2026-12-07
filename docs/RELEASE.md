# Arcline — Release & Chrome Web Store Publishing Guide

## 1. Pre-Release Quality Gate

Run all automated quality gates before packaging or tagging a release:

```bash
just check            # Biome format/lint + TypeScript strict typecheck + Vitest unit & engine tests
just build            # Production Manifest V3 bundle -> extension/dist/
just check-extension  # Real-browser chrome.developerPrivate 0-error diagnostics + 2x live reload
just e2e              # Real-browser Playwright E2E (Brave / Chromium). The 1.0.2 tag had 10 tests in 3 files.
just package          # Validates manifest/icons/IIFE and builds release/arcline-<manifest.version>-cws.zip
```

## 2. Chrome Web Store Submission

`1.0.2` was submitted on 2026-11-29 from a local `release/arcline-1.0.2-cws.zip` that includes the context-menu fix built that day. Chrome Web Store review was approved. The images in that approved listing are overlay, command bar, settings, theme studio, and tools.

[CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md) now describes a later, prepared listing: hero, overlay, command bar, theme studio, and tools, plus a 440×280 promo tile, with short copy that leads with local-first and no account. Those images are not in git. They have not been re-uploaded in the Developer Dashboard. Use that file when preparing the next upload. It does not describe the listing that review already approved.

The steps below are how the approved `1.0.2` upload was made. Step 4 used the listing text from that day. Today's [CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md) is the prepared follow-up, not a second copy of the approved listing.

1. Run `just package` to generate the clean submission archive at `release/arcline-<manifest.version>-cws.zip` (the manifest is `1.0.4`, so the file is `release/arcline-1.0.4-cws.zip`).
   - `extension/scripts/package-cws.mjs` verifies that `manifest_version` is `3`, `description` is `<= 132` characters, all icon sizes exist, `overlay.js` is a pure IIFE with zero ES `import`/`export` statements, and no sourcemaps or dev files are included.
2. Open the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).
3. Upload `release/arcline-1.0.2-cws.zip`.
4. Copy the store listing text, single-purpose statement, permission justifications, privacy disclosures, and screenshot captions directly from [CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md).
5. Set the Privacy Policy URL to `https://github.com/yama662607/Arcline/blob/main/PRIVACY.md` (or your GitHub Pages equivalent).

## 3. GitHub Release

GitHub tag `1.0.0` is `2cab6d5`. Tag `1.0.2` is `ec7c868`. Tag `1.0.3` is `c969373`. Tag `1.0.4` is the current source release. `1.0.1` was not tagged or uploaded. Do not move the `1.0.0`, `1.0.2`, or `1.0.3` tags.

The `1.0.2` asset `arcline-1.0.2-cws.zip` was uploaded on 2026-11-28 (268335 bytes, sha256 `9a8b9e2e231ce808b46f6043d84efb8b7a0e09bda0df35d6df25149c2ead16c5`). That zip is older than the store submission: it does not include the context-menu fix. The Chrome Web Store review approved a later local zip from 2026-11-29. The live store listing is still that 1.0.2 package until the 1.0.4 submission is approved.

`1.0.3` is the GitHub Release of `main` on 2026-12-03. The asset is `arcline-1.0.3-cws.zip` (271713 bytes, sha256 `bbbe0cd4a8d0a31a3a177bd0ca8df1d64dec037c135fb3cab4d9280f9ffd1fc2`). `overlay.js` in that build is 37.33 kB, gzip 10.54 kB. It was never uploaded to the Chrome Web Store, and it will not be: its folder preview flickers and closes late.

`1.0.4` is the GitHub Release of `main` on 2026-12-07, with the folder preview fixes. The asset is `arcline-1.0.4-cws.zip` (272563 bytes, sha256 `83034e1b4ee81d5765b4556783b725a940520e2a6b052d39b783609e79154618`). `overlay.js` in that build is 37.53 kB, gzip 10.60 kB. That zip was submitted to the Chrome Web Store on 2026-12-08 and is pending review (the live listing stays 1.0.2 until approval). The prepared listing text is [CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md).

The steps below are how `1.0.2` was published. Do not run them again for the same tag.

1. Ensure `main` is up to date and GitHub Actions CI is green.
2. Tag and push the store version:
   ```bash
   git tag 1.0.2
   git push origin main --tags
   ```
3. Attach `release/arcline-1.0.2-cws.zip` to that GitHub Release so users who prefer unpacked / manual installation can download the prebuilt bundle directly.

## 4. Support & Issue Tracking

- GitHub Repository: https://github.com/yama662607/Arcline
- Issue Tracker: https://github.com/yama662607/Arcline/issues
