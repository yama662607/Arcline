# Arcline — Release & Chrome Web Store Publishing Guide

## 1. Pre-Release Quality Gate

Run all automated quality gates before packaging or tagging a release:

```bash
scripts/verify.sh quick         # Biome format/lint + TypeScript strict typecheck + Vitest unit & engine tests
scripts/verify.sh ui            # MV3 build, diagnostics, two reloads, Playwright E2E
scripts/verify.sh keys          # macOS and Brave, takes over the keyboard and pointer
scripts/release.sh package      # Validates manifest/icons/IIFE and builds release/arcline-<manifest.version>-cws.zip
```

## 2. Chrome Web Store Submission

The dashboard is filled by `extension/scripts/cws-submit.mjs`. The store blocks extensions (the Playwright extension included) from scripting its pages, so the script drives a dedicated Brave profile at `~/.local/share/cws-publisher/browser-profile` (shared with the chrome-web-store-submit skill) over CDP on port 9333. The first run opens that browser; sign in once to the publisher account and the profile keeps the session.

### Submission folder

`release/cws-listing/` (gitignored) holds everything the dashboard needs:

```
listing.json                 optional: publisherId, itemId, defaultLanguage ("en"), autoPublish (true), package
en/description.txt           detailed description, plain text (no Markdown)
en/screenshots/*.png         1-5 images, 1280x800 or 640x400, no alpha, uploaded in file-name order
ja/description.txt
ja/screenshots/*.png
global/screenshots/*.png     optional "all languages" screenshots; default: the en screenshots
global/promo-small.png       optional 440x280 small promo tile
global/promo-marquee.png     optional 1400x560 marquee tile
```

The package is `release/arcline-<manifest version>-cws.zip`. The short description comes from `_locales` inside the package, so it is not in the folder.

`scripts/release.sh prepare` writes the folder from the two detailed descriptions in [store/](store/) (`description.en.txt`, `description.ja.txt`) and the image paths in the assets table of [CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md). `scripts/release.sh fill` and `scripts/release.sh submit` run it first.

To change the listing text, edit the file in `docs/store/`. Do not edit the descriptions or screenshots in the folder or the dashboard: the next `fill` overwrites them (a marquee tile or global screenshots you add to the folder are kept). The files are uploaded as they are, so no Markdown.

### Steps

1. `scripts/release.sh package` builds the zip. `extension/scripts/package-cws.mjs` checks the manifest, icons, the IIFE `overlay.js`, and that no sourcemaps or dev files are included.
2. `scripts/release.sh prepare` writes and validates the folder. Validation stops on wrong image sizes, alpha channels, more than five screenshots, Markdown marks, and keyword lists such as `gh, yt, wiki, gpt, pplx, g` (1.0.4 was rejected once for exactly that, "Yellow Argon").
3. `scripts/release.sh check` reads the dashboard and changes nothing: item status, draft and published versions.
4. `scripts/release.sh fill` uploads the package if the draft is older, replaces both descriptions, deletes and re-uploads every screenshot and the promo tiles, and saves the draft. It refuses to run while the item is waiting for review. `--skip-images` and `--skip-package` narrow it.
5. Look over the draft in the dashboard, then `scripts/release.sh submit --skip-images` (it runs `fill` again; the package and unchanged text are skipped, and `--skip-images` avoids re-uploading the images you reviewed) sends it for review and waits until the status reads 審査待ち. If the dashboard will not submit, the script prints its "送信できない理由" list.

Privacy answers, permission justifications, category, homepage and support URLs are not touched by the script; they stay as set in the dashboard. Their copy is in [CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md).

## 3. GitHub Release

GitHub tag `1.0.0` is `2cab6d5`. Tag `1.0.2` is `ec7c868`. Tag `1.0.3` is `c969373`. Tag `1.0.4` is `f40bb94`. Tag `1.0.5` is the previous published release. Tag `1.0.6` is `32e84da` (GitHub Release published and submitted to the Chrome Web Store on 2026-12-27, pending review). `1.0.1` was not tagged or uploaded. Do not move the `1.0.0`, `1.0.2`, or `1.0.3` tags.

The `1.0.2` asset `arcline-1.0.2-cws.zip` was uploaded on 2026-11-28 (268335 bytes, sha256 `9a8b9e2e231ce808b46f6043d84efb8b7a0e09bda0df35d6df25149c2ead16c5`). That zip is older than the store submission: it does not include the context-menu fix. The Chrome Web Store review approved a later local zip from 2026-11-29. That 1.0.2 package stayed live until 1.0.4 was published on 2026-12-08.

`1.0.3` is the GitHub Release of `main` on 2026-12-03. The asset is `arcline-1.0.3-cws.zip` (271713 bytes, sha256 `bbbe0cd4a8d0a31a3a177bd0ca8df1d64dec037c135fb3cab4d9280f9ffd1fc2`). `overlay.js` in that build is 37.33 kB, gzip 10.54 kB. It was never uploaded to the Chrome Web Store, and it will not be: its folder preview flickers and closes late.

`1.0.4` is the GitHub Release of `main` on 2026-12-07, with the folder preview fixes. The asset is `arcline-1.0.4-cws.zip` (272563 bytes, sha256 `83034e1b4ee81d5765b4556783b725a940520e2a6b052d39b783609e79154618`). `overlay.js` in that build is 37.53 kB, gzip 10.60 kB. That zip was submitted to the Chrome Web Store on 2026-12-08, rejected the same day for a keyword list in the description (the site-search shortcuts), and resubmitted on 2026-12-08 with that sentence rewritten. It was approved and published on 2026-12-08, and stayed live until 1.0.5.

`1.0.5` is the GitHub Release of `main` on 2026-12-23. The asset is `arcline-1.0.5-cws.zip` (293100 bytes, sha256 `1609d04c9ca474cad00b1189e8e15a29e7c280f629848d1055ebfa3785eaaa79`). That zip was submitted to the Chrome Web Store on 2026-12-23, to publish on approval. It passed review, and the live listing was confirmed to be 1.0.5 on 2026-12-25. It holds the Tab Switcher with page pictures, next/back across Spaces and ⌫ to close a tab, which adds the `<all_urls>` host permission. Its five screenshots and promo tile were captured again on 2026-12-23, with the Tab Switcher in the tools poster's slot.

`1.0.6` is the GitHub Release of `main` (`32e84da`) on 2026-12-27. The asset is `arcline-1.0.6-cws.zip` (318268 bytes, sha256 `e930aa8fc0425fc7eb0d0023c1da55bbbf4662d24b8a31bb33edf96bfe1631e1`). It was submitted to the Chrome Web Store on 2026-12-27, to publish on approval, reusing the 1.0.5 screenshots and promo tile. It adds the in-page docked sidebar (`document_start`, local layout fitting including centered players and overflowing flex rows), the left-aligned resizable native Side Panel fallback on restricted pages, and the security, privacy, preview, Command Bar, modal, zoom, scroll-restore, focus-return, window-isolation, and flicker fixes.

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
