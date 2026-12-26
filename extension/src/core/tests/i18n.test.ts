import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import manifest from '../../../public/manifest.json';
import { LANGUAGE_OPTIONS, LANGUAGES } from '../languages';
import { completeSettings } from '../settings';
import { describe, expect, it } from 'vitest';
import { createTranslator, DICTIONARY, type MessageKey, resolveLanguage } from '../i18n';

describe('resolveLanguage', () => {
  it('honours explicit preferences', () => {
    expect(resolveLanguage('en', 'ja-JP')).toBe('en');
    expect(resolveLanguage('ja', 'en-US')).toBe('ja');
  });

  it('resolves auto from the browser language', () => {
    expect(resolveLanguage('auto', 'ja')).toBe('ja');
    expect(resolveLanguage('auto', 'ja-JP')).toBe('ja');
    expect(resolveLanguage('auto', 'en-US')).toBe('en');
    expect(resolveLanguage('auto', 'fr')).toBe('en');
    expect(resolveLanguage(undefined, undefined)).toBe('en');
  });
});

describe('dictionary', () => {
  it.each(LANGUAGES)(
    'matches the English key set, nonempty values and placeholders for %s',
    (lang) => {
      const keys = Object.keys(DICTIONARY.en).sort() as MessageKey[];
      expect(Object.keys(DICTIONARY[lang]).sort()).toEqual(keys);
      const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
      for (const key of keys) {
        const message = DICTIONARY[lang][key];
        if (!key.endsWith('.placeholder')) expect(message, key).not.toBe('');
        expect(tokens(message), key).toEqual(tokens(DICTIONARY.en[key]));
      }
    },
  );
});

describe('createTranslator', () => {
  it('interpolates params and leaves unknown placeholders alone', () => {
    const t = createTranslator('en');
    expect(t('settings.nav.archive', { count: 3 })).toBe('Archive (3)');
    expect(t('settings.nav.archive', { name: 'X' })).toBe('Archive ({count})');
  });
});

it('exposes exactly the available dictionaries, browser locales and saved preferences', () => {
  const dir = join(import.meta.dirname, '../../../public/_locales');
  const locales = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect([...LANGUAGES].sort()).toEqual(Object.keys(DICTIONARY).sort());
  expect(locales.sort()).toEqual([...LANGUAGES].sort());
  expect(manifest.default_locale).toBe('en');
  for (const { value } of LANGUAGE_OPTIONS) {
    expect(completeSettings({ language: value }).language).toBe(value);
  }
  const required = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+?)__/g)].map(
    ([, key]) => key ?? '',
  );
  expect(required).toContain('extName');
  for (const language of LANGUAGES) {
    expect(resolveLanguage('auto', `${language.toUpperCase()}-XX`)).toBe(language);
    const messages = JSON.parse(readFileSync(join(dir, language, 'messages.json'), 'utf8'));
    for (const key of required) {
      expect(messages[key]?.message, `${language} ${key}`).toMatch(/\S/);
    }
  }
});
