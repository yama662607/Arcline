/**
 * Opt-in diagnostics for errors that are intentionally tolerated (tab closed mid-operation,
 * content script not injected yet, ...). Silent by default; enable from the Service Worker
 * DevTools console with:
 *
 *   chrome.storage.local.set({ 'arcline:debug': true })
 */
export const DEBUG_STORAGE_KEY = 'arcline:debug';

let enabled = false;

export function setDebugLogging(on: boolean): void {
  enabled = on;
}

export function isDebugLogging(): boolean {
  return enabled;
}

/** Hydrates the flag from storage and keeps it in sync. Safe to call outside extension contexts. */
export function initDebugLogging(): void {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  void chrome.storage.local
    .get(DEBUG_STORAGE_KEY)
    .then((res) => setDebugLogging(res[DEBUG_STORAGE_KEY] === true))
    .catch(debugWarn('debug-log: read flag'));
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'local' && DEBUG_STORAGE_KEY in changes) {
      setDebugLogging(changes[DEBUG_STORAGE_KEY]?.newValue === true);
    }
  });
}

/**
 * Rejection handler for tolerated failures: resolves to `undefined` like `.catch(() => undefined)`,
 * but logs `label` and the error when debug logging is enabled.
 */
export function debugWarn(label: string): (err: unknown) => undefined {
  return (err) => {
    if (enabled) console.warn(`[Arcline] ${label}`, err);
    return undefined;
  };
}

/** Logs like {@link debugWarn}, then returns `fallback` so the caller keeps its recovery value. */
export function debugFallback<T>(label: string, fallback: T): (err: unknown) => T {
  return (err) => {
    debugWarn(label)(err);
    return fallback;
  };
}
