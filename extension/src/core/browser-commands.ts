import type { CustomCommandAction } from './types';

/** The manifest's `commands`. browser-commands.test.ts keeps the two equal. */
export const BROWSER_COMMANDS = [
  'toggle-sidebar',
  'next-space',
  'previous-space',
  'toggle-pin',
  'open-command-bar',
  'open-tab-switcher',
  'open-tab-switcher-back',
] as const;

export type BrowserCommand = (typeof BROWSER_COMMANDS)[number];

/** The browser command that does the same thing as each in-page custom shortcut. */
export const CUSTOM_ACTION_COMMANDS = {
  openCommandBar: 'open-command-bar',
  toggleSidebar: 'toggle-sidebar',
  nextSpace: 'next-space',
  previousSpace: 'previous-space',
  togglePin: 'toggle-pin',
} as const satisfies Record<CustomCommandAction, BrowserCommand>;

/** Commands that act on the current Space or tab. */
export type SpaceOrPinCommand = Extract<
  BrowserCommand,
  'next-space' | 'previous-space' | 'toggle-pin'
>;

/** Commands a page may ask the Service Worker to run (`arclineTriggerCommand`). */
export type TriggerCommand = 'open-command-bar' | SpaceOrPinCommand;
