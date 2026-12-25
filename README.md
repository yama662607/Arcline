<div align="center">

# Arcline

**A sidebar and command bar for Chrome and Brave. Spaces, pins, and history search. Raycast can open it from other apps.**

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4f46e5?style=flat-square)](extension/public/manifest.json)
[![Languages: EN / JA](https://img.shields.io/badge/i18n-English%20%7C%20日本語-10b981?style=flat-square)](README.ja.md)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square)](LICENSE)

[**Chrome Web Store**](https://chromewebstore.google.com/detail/arcline/jplgpgpmmnenggkbjjiokhpnpajlcgdp) · [**English**](README.md) · [**日本語**](README.ja.md) · [**Raycast Extension**](integrations/raycast/README.md) · [**CLI**](packages/arcline-cli/README.md) · [**llms.txt**](llms.txt) · [**Privacy**](PRIVACY.md)

</div>

---

## Coming from Arc?

Arc stops working on December 22, 2026. Arcline brings your Arc sidebar to Chrome or Brave.

1. Copy your Arc sidebar file somewhere safe now, while Arc still opens:
   - macOS: `~/Library/Application Support/Arc/StorableSidebar.json`
   - Windows: `%LOCALAPPDATA%\Packages\TheBrowserCompany.Arc_ttt1ap7aakyb4\LocalCache\Local\Arc\StorableSidebar.json`
2. Install Arcline from the [Chrome Web Store](https://chromewebstore.google.com/detail/arcline/jplgpgpmmnenggkbjjiokhpnpajlcgdp).
3. On the welcome screen, choose **Yes, bring my Arc over** and pick the file (you can also do this later in Settings → Arc). Spaces, colors, grain, icons, pins, nested folders, and Top Apps are added as bookmarks under `Other Bookmarks / Arcline`. Your existing bookmarks stay as they are.

Something did not come over, or you miss an Arc feature? Tell us in [Discussions](https://github.com/yama662607/Arcline/discussions) or the [feedback form](https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform).

Arcline is an independent project and is not affiliated with The Browser Company.

---

## Overview

Arcline is an Arc-like sidebar for Chrome, Brave, and other Chromium browsers. Pins live in your bookmarks. The extension does not send them anywhere.

- **Sidebar (`⌃G`)**: Uses no width until the pointer rests on the left edge. A fast pass from another monitor does not open it, and page zoom does not resize it. Press `⌃G` to keep it open beside every page; the page makes room for it. On `chrome://` and `brave://` pages, it opens in the Side Panel (`Ctrl+B`) and closes again on a normal web page.
- **Command Bar (`⌘T`)**: New Tab is a search box for open tabs, Favorites, Space pins, history, archived tabs, and site search (`g`, `gh`, `yt`, `wiki`, `gpt`, `pplx`, then `Tab`).
- **Spaces & Themes**: Favorites and Space folders are bookmarks under `Other Bookmarks / Arcline`. A two-finger horizontal swipe on the sidebar changes Spaces and does not trigger Back or Forward. Themes are OKLCH gradients (1–3 colors) with optional film grain.
- **Arc Import**: Import `StorableSidebar.json` with Spaces, colors, grain, icons, pins, nested folders, and Top Apps.
- **CLI & Agent Skill**: The `arcline` CLI reads Spaces, bookmarks, and a copy of history, and can export JSON or convert an Arc sidebar file. See [packages/arcline-cli](packages/arcline-cli/README.md).

---

## Hotkeys

Chrome's suggested global shortcuts are limited to digit keys. Use the Raycast extension, or set **Open the Arcline Command Bar** to **Global** at `chrome://extensions/shortcuts` (or `brave://extensions/shortcuts`).

With the [Raycast Extension](integrations/raycast/README.md), bind a global shortcut (such as `⌥ Space` or `⌘ ⇧ K`) to:

- **Search Arcline Command Bar**: Search open tabs, Favorites, Space pins, history, and site prefixes in Raycast.
- **Arcline Favorites**: List Favorites and assign Raycast Quicklink hotkeys.
- **Open Arcline New Tab**: Focus Brave or Chrome and open a Command Bar tab.
- **Browse Arcline Spaces**, **Switch Arcline Space**, **Pin Current Tab**, and **Add Pin to Arcline Space**.

---

## Install

**Extension**: install from the [Chrome Web Store](https://chromewebstore.google.com/detail/arcline/jplgpgpmmnenggkbjjiokhpnpajlcgdp) (Chrome and Brave). The steps below are for the optional tools.

```bash
# 1. Agent Skill (choose either)
npx skills add yama662607/Arcline
gh skill install yama662607/Arcline

# 2. Arcline CLI (@arcline/cli, Node.js 22+, no runtime dependencies)
git clone https://github.com/yama662607/Arcline.git && cd Arcline
bun link --cwd packages/arcline-cli   # or: npm link ./packages/arcline-cli
arcline --help && arcline spaces --json

# 3. Raycast Extension (macOS / Windows)
cd integrations/raycast && npm install && npm run build
# Then open Raycast -> Import Extension -> select integrations/raycast
```

Agent install prompt: [docs/agent-install.md](docs/agent-install.md)

---

## CLI (`arcline`) & Agent Skill

The CLI prints JSON with `--json`. See [packages/arcline-cli](packages/arcline-cli/README.md), [skills/arcline/SKILL.md](skills/arcline/SKILL.md), and [llms.txt](llms.txt).

```bash
arcline doctor --json
arcline spaces --json
arcline search "kubernetes" --history --json
arcline export --out arcline-context.json --json
arcline import-arc --file ~/Library/Application\ Support/Arc/StorableSidebar.json --json
```

*(Without linking globally, replace `arcline` with `node packages/arcline-cli/bin/arcline.mjs`.)*

---

## Brave Setup

1. Open Brave **Settings → Appearance → Tabs**:
   - Turn on **Use vertical tabs**
   - Turn on **Hide completely when minimized**
   - Select **Show on the right** (puts Brave's own tab strip on the right, so the left edge is free for Arcline)
2. Collapse the vertical tab bar.
3. Set **Side panel position** to **Left** so `brave://` pages open Arcline on the left.

> **Tab group prompt:** That prompt is about the live tab group. Arcline's Space and pins are bookmarks, so they stay. You can check **Don't ask again** (or turn off *Automatically save tab groups* in Appearance settings).

---

## Development

Requirements: Node.js 22+, `pnpm` 9+, `just` (optional).

```bash
pnpm install
just check            # format, lint, types, tests
just build            # MV3 bundle -> extension/dist/ (includes standalone IIFE overlay.js)
just check-extension  # real-browser diagnostics + reload check
just e2e              # Playwright E2E suite (Brave / Chromium)
just package          # validate and build release/arcline-<manifest.version>-cws.zip
node --test packages/arcline-cli/test/cli.test.mjs
```

## Privacy

Arcline does not make network requests. Details are in [PRIVACY.md](PRIVACY.md) and [CHROMEWEBSTORE.md](CHROMEWEBSTORE.md).

## Feedback & Support

- **Feedback form (no login required)**: [Submit via Google Form](https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform)
- **Bug reports & feature requests**: [Open an Issue](https://github.com/yama662607/Arcline/issues/new/choose)
- **Questions, ideas, and Arc migration stories**: [GitHub Discussions](https://github.com/yama662607/Arcline/discussions)
- **Want to help?** Testing on Windows or other Chromium browsers and translations need no deep knowledge of the code: see [help wanted](https://github.com/yama662607/Arcline/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22) and [CONTRIBUTING.md](CONTRIBUTING.md).

## License

GPL-3.0 — see [LICENSE](LICENSE).
