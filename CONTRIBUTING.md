# Contributing to Arcline

Thank you for your interest in contributing to Arcline!

## Principles

1. **Zero webpage overhead**: Do not add `<all_urls>` content scripts or heavy runtime dependencies.
2. **Pure core, central writer**: Keep domain derivation and parsers pure under `extension/src/core/` (zero `chrome.*` imports). Route all Chrome mutations through `Engine`'s `SerialQueue` in `extension/src/background/engine.ts`.
3. **Bookmarks as source of truth**: Persistent user data (Favorites, Spaces, Pinned tabs, Folders) lives in `chrome.bookmarks` so uninstalls or browser restarts never lose links.

## Workflow

1. Create a dedicated branch (`feature/<topic>` or `fix/<topic>`).
2. Run quality gates before opening a PR:
   ```bash
   scripts/dev.sh setup
   scripts/verify.sh quick
   scripts/verify.sh ui
   ```
3. Use `scripts/dev.sh fix` for formatting and lint fixes. Keep the [verification matrix](.agents/skills/verify/SKILL.md) current when tests change. Add unit tests under `extension/src/core/tests/` for pure logic and integration tests in `extension/src/background/engine.test.ts` for new engine commands.
4. Use [Conventional Commits](https://www.conventionalcommits.org/).

## Ways to help without writing code

Arc stops working on December 22, 2026, and many people are moving their Spaces over at once. These help the most right now:

- **Try the Arc import and report what did not come over.** Use the [Arc import problem](https://github.com/yama662607/Arcline/issues/new?template=arc_import.yml) form. Do not attach your `StorableSidebar.json`: it contains your URLs.
- **Test on Windows, or on another Chromium browser** (Edge, Vivaldi, Opera, Helium). See the issues labelled [help wanted](https://github.com/yama662607/Arcline/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22).
- **Tell us which Arc feature you miss** in [Discussions](https://github.com/yama662607/Arcline/discussions).
- **Translate.** The UI is English and Japanese today; the translation issue explains where the strings live.

English and Japanese are both welcome. 日本語での報告・質問も歓迎です。
