import { SITE_SEARCHES } from '../core/command-bar';
import { sanitizeCustomSiteSearch } from '../core/settings';
import type { CustomSiteSearch } from '../core/types';
import { storage } from '../shared/storage';

export async function listSiteSearches() {
  const settings = await storage.getSettings();
  const disabled = new Set(settings.disabledSiteSearchIds);
  const customByPrefix = new Map<string, CustomSiteSearch>();
  for (const c of settings.customSiteSearches) {
    customByPrefix.set(c.prefix.toLowerCase(), c);
  }
  const builtIn = SITE_SEARCHES.map((s) => ({
    id: s.id,
    prefix: s.prefix,
    label: s.label,
    urlTemplate: s.urlTemplate,
    accent: s.accent,
    builtIn: true,
    enabled: !disabled.has(s.id),
    overriddenByCustom: customByPrefix.has(s.prefix.toLowerCase()),
  }));
  const custom = settings.customSiteSearches.map((c) => ({
    id: c.id,
    prefix: c.prefix,
    label: c.label,
    urlTemplate: c.urlTemplate,
    accent: c.accent ?? '#6366f1',
    builtIn: false,
    enabled: !disabled.has(c.id),
  }));
  return { builtIn, custom, disabledSiteSearchIds: settings.disabledSiteSearchIds };
}

export async function addSiteSearch(params: Record<string, unknown>) {
  const settings = await storage.getSettings();
  const rawPrefix = typeof params.prefix === 'string' ? params.prefix.trim().toLowerCase() : '';
  const cleaned = sanitizeCustomSiteSearch({
    id: `custom:${rawPrefix}`,
    prefix: rawPrefix,
    label: params.label,
    urlTemplate: params.urlTemplate ?? params.url,
    accent: params.accent,
  });
  if (!cleaned) {
    throw new Error(
      'Invalid site search: prefix (a-z/0-9), label, and http(s) URL with %s are required.',
    );
  }
  const rest = settings.customSiteSearches.filter(
    (c) => c.prefix.toLowerCase() !== cleaned.prefix.toLowerCase(),
  );
  await storage.setSettings({
    ...settings,
    customSiteSearches: [...rest, cleaned],
  });
  return cleaned;
}

export async function editSiteSearch(params: Record<string, unknown>) {
  const settings = await storage.getSettings();
  const targetPrefix = typeof params.prefix === 'string' ? params.prefix.trim().toLowerCase() : '';
  const existing = settings.customSiteSearches.find(
    (c) => c.prefix.toLowerCase() === targetPrefix || c.id === targetPrefix,
  );
  const builtIn = SITE_SEARCHES.find(
    (s) => s.prefix.toLowerCase() === targetPrefix || s.id === targetPrefix,
  );
  const base = existing ?? builtIn;
  if (!base) throw new Error(`Site search not found: "${targetPrefix}"`);
  const nextPrefix =
    typeof params.newPrefix === 'string' && params.newPrefix.trim()
      ? params.newPrefix.trim().toLowerCase()
      : base.prefix;
  const cleaned = sanitizeCustomSiteSearch({
    id: existing?.id ?? `custom:${nextPrefix}`,
    prefix: nextPrefix,
    label: typeof params.label === 'string' && params.label.trim() ? params.label : base.label,
    urlTemplate:
      typeof params.urlTemplate === 'string' && params.urlTemplate.trim()
        ? params.urlTemplate
        : typeof params.url === 'string' && params.url.trim()
          ? params.url
          : base.urlTemplate,
    accent: typeof params.accent === 'string' && params.accent.trim() ? params.accent : base.accent,
  });
  if (!cleaned) throw new Error('Invalid updated site search fields.');
  const rest = settings.customSiteSearches.filter(
    (c) =>
      c.id !== existing?.id &&
      c.prefix.toLowerCase() !== targetPrefix &&
      c.prefix.toLowerCase() !== cleaned.prefix.toLowerCase(),
  );
  await storage.setSettings({
    ...settings,
    customSiteSearches: [...rest, cleaned],
  });
  return cleaned;
}

export async function deleteSiteSearch(params: Record<string, unknown>) {
  const settings = await storage.getSettings();
  const target =
    typeof params.prefix === 'string'
      ? params.prefix.trim().toLowerCase()
      : typeof params.id === 'string'
        ? params.id.trim().toLowerCase()
        : '';
  const match = settings.customSiteSearches.find(
    (c) => c.prefix.toLowerCase() === target || c.id.toLowerCase() === target,
  );
  if (!match) throw new Error(`Custom site search not found: "${target}"`);
  await storage.setSettings({
    ...settings,
    customSiteSearches: settings.customSiteSearches.filter((c) => c.id !== match.id),
    disabledSiteSearchIds: settings.disabledSiteSearchIds.filter((id) => id !== match.id),
  });
  return { deleted: true, id: match.id, prefix: match.prefix };
}

export async function setSiteSearchEnabled(params: Record<string, unknown>) {
  const settings = await storage.getSettings();
  const ref =
    typeof params.id === 'string'
      ? params.id.trim()
      : typeof params.prefix === 'string'
        ? params.prefix.trim()
        : '';
  const enabled = Boolean(params.enabled);
  const lower = ref.toLowerCase();
  const customMatch = settings.customSiteSearches.find(
    (c) => c.id.toLowerCase() === lower || c.prefix.toLowerCase() === lower,
  );
  const builtInMatch = SITE_SEARCHES.find(
    (s) => s.id.toLowerCase() === lower || s.prefix.toLowerCase() === lower,
  );
  const targetId = customMatch?.id ?? builtInMatch?.id;
  if (!targetId) throw new Error(`Site search not found: "${ref}"`);
  const nextDisabled = new Set(settings.disabledSiteSearchIds);
  if (enabled) nextDisabled.delete(targetId);
  else nextDisabled.add(targetId);
  await storage.setSettings({
    ...settings,
    disabledSiteSearchIds: [...nextDisabled],
  });
  return { id: targetId, enabled };
}
