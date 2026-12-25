# Arcline — Known Limitations & Browser Notes

## 1. Internal Browser Pages (`chrome://`, `brave://`, Chrome Web Store)

- **Browser Security Boundary**: Chromium prohibits content script injection (`overlay.js`) on internal browser pages (`chrome://`, `brave://`, `edge://`) and on `https://chromewebstore.google.com/`.
- **How Arcline Handles It**:
  - When you switch Spaces or click a tab pointing to an internal page from the sidebar, Arcline automatically opens the browser's native `chrome.sidePanel` styled with the same rounded card frame, width (`overlayWidthPx`), and Space theme.
  - Because content scripts cannot run inside `brave://` or `chrome://` pages, moving the cursor to the left edge while already on an internal page cannot be detected by JavaScript; therefore, once the native Side Panel is open on an internal page, it intentionally **stays open** even when you move your cursor away (press `Ctrl+B` or `Esc` inside the panel if you want to close it manually, or switch back to any normal webpage where it closes automatically).
  - Clicking `+ New Tab` inside Arcline opens Arcline's Space-themed color canvas (`empty-space.html`) rather than `chrome://newtab`, so left-edge cursor hover works immediately on newly opened tabs.

## 1b. Sidebar Docked in the Page

The browser's own side panel cannot be made narrower than Chromium's built-in minimum (about 418px in Brave with vertical tabs), so docking (`⌃G`) draws the sidebar in the page and lays the page out beside it (`content/page-fit.ts`, `content/sheet-fit.ts`). What it cannot reach:

- **Widths decided by the page's own JavaScript** (`window.innerWidth`, `matchMedia`). Such a page may pick the layout for the whole window, and its right side is then cut or needs horizontal scrolling (VS Code for the Web: the editor's right edge; SoundCloud; YouTube's watch page by about 11px). When a script and the rewritten media queries disagree and the page's own fixed left bar would cover its text (Kaggle), the media queries go back to the whole window.
- **Media queries and `vw` lengths in stylesheets of another origin served without CORS**. The browser does not let an extension read their rules; boxes they make too wide are corrected one by one instead.
- **Pages Arcline cannot draw in** (`brave://`, the Chrome Web Store): the browser's side panel stands in, at its own width.
- **SVG and XML files opened by themselves**: they cannot show HTML elements, so there is no sidebar, docked or hovering.
- **After an update of the extension**, open pages show a notice in the sidebar's place until they are reloaded or the notice is closed.

## 2. Brave Browser Vertical Tab Bar (`0px` Setup)

- In Brave, enabling **Hide completely when minimized** for vertical tabs also forces Brave's native hover-expansion on whichever edge the native vertical tab bar is docked to.
- **Recommended Setup**: In `brave://settings/appearance`, set **Tabs → Use vertical tabs → Show on the right** with **Hide completely when minimized** enabled, and set **Side panel → Left**. This keeps the native tab bar at `0px` and dedicates the entire left screen edge exclusively to Arcline.

## 3. Auto-Archive Capacity

- Auto-archived temporary tabs are stored locally in `chrome.storage.local` (up to the most recent 200 entries). Permanent links should be saved as **Favorites** or **Pinned Tabs** (which are stored directly in `chrome.bookmarks` under `Other Bookmarks / Arcline` with no limit).

## 4. Reporting Issues

Please report bugs or feature requests at:
https://github.com/yama662607/Arcline/issues
