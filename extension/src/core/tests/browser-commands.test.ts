import { describe, expect, it } from 'vitest';
import manifest from '../../../public/manifest.json';
import { BROWSER_COMMANDS } from '../browser-commands';

describe('browser commands', () => {
  it('are exactly the commands the manifest declares', () => {
    expect([...BROWSER_COMMANDS].sort()).toEqual(Object.keys(manifest.commands).sort());
  });
});
