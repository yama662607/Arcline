export const LANGUAGE_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
] as const;

export type LanguagePreference = (typeof LANGUAGE_OPTIONS)[number]['value'];
export type Language = Exclude<LanguagePreference, 'auto'>;
export const LANGUAGES = LANGUAGE_OPTIONS.map(({ value }) => value).filter(
  (value) => value !== 'auto',
);
