/**
 * The start page (`empty-space.html`) is reached in four ways. The URL is parsed exactly once into
 * this union; everything else switches on `kind` instead of combining boolean flags.
 *
 * | URL                                        | kind     | Command Bar | Esc / close                       |
 * |--------------------------------------------|----------|-------------|-----------------------------------|
 * | `?mode=modal` (iframe over a webpage)      | `modal`  | open        | tell the host overlay to close    |
 * | `?commandBar=1&popup=1` (no normal window) | `popup`  | open        | close the popup window            |
 * | `?commandBar=1[&returnTabId=N]`, or bare   | `newtab` | open        | return to the origin tab, close   |
 * | `?spaceId=S[&openOverlay=1]`               | `canvas` | hidden      | hide the Command Bar              |
 *
 * `spaceId` may accompany `newtab`/`popup` to pick the Space whose theme is shown.
 */
export type StartPageMode =
  | { kind: 'modal' }
  | { kind: 'popup'; spaceId?: string }
  | { kind: 'newtab'; spaceId?: string; returnTabId?: number }
  | { kind: 'canvas'; spaceId: string; openOverlay: boolean };

export function parseStartPageMode(search: string): StartPageMode {
  const params = new URLSearchParams(search);
  if (params.get('mode') === 'modal') return { kind: 'modal' };
  const spaceId = params.get('spaceId') || undefined;
  if (params.get('popup') === '1') return { kind: 'popup', spaceId };
  if (params.get('commandBar') === '1' || !spaceId) {
    const raw = params.get('returnTabId');
    const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
    return {
      kind: 'newtab',
      spaceId,
      returnTabId: Number.isInteger(parsed) ? parsed : undefined,
    };
  }
  return { kind: 'canvas', spaceId, openOverlay: params.get('openOverlay') === '1' };
}

export function requestedSpaceIdOf(mode: StartPageMode): string | undefined {
  return mode.kind === 'modal' ? undefined : mode.spaceId;
}

/** The Command Bar starts open everywhere except on a Space's empty canvas. */
export function commandBarInitiallyVisible(mode: StartPageMode): boolean {
  return mode.kind !== 'canvas';
}
