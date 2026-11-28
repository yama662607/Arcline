const MAC_UA_RE = /Macintosh|Mac OS X|MacIntel/i;

/** True for macOS user agents. Pure so it can be unit-tested without a browser. */
export function isMacUserAgent(userAgent: string): boolean {
  return MAC_UA_RE.test(userAgent);
}

/** Evaluated once per page; shortcut labels use ⌘/⌃ on macOS and Ctrl elsewhere. */
export const IS_MAC = typeof navigator !== 'undefined' && isMacUserAgent(navigator.userAgent);
