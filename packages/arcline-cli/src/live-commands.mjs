import { CliError } from './common.mjs';

const integer = (value) => (Number.isInteger(Number(value)) ? Number(value) : undefined);
const finite = (value) => (Number.isFinite(Number(value)) ? Number(value) : undefined);
/** Leaves the key out when there is no value, so the extension keeps its own default. */
const optional = (key, value) => (value === undefined ? {} : { [key]: value });

const remove = (method) => ({
  method,
  needs: ['id'],
  params: (o) => ({
    id: o.id,
    recursive: Boolean(o.recursive),
    dryRun: Boolean(o['dry-run']),
  }),
});
const move = (method) => ({
  method,
  needs: ['id', 'space'],
  params: (o) => ({
    id: o.id,
    space: o.space,
    folder: o.folder,
    ...optional('index', o.index === undefined ? undefined : integer(o.index)),
  }),
});
const rename = (method) => ({
  method,
  needs: ['id', 'title'],
  params: (o) => ({ id: o.id, title: o.title }),
});
const setSiteSearch = (enabled) => ({
  method: 'siteSearch.setEnabled',
  needsOne: ['id', 'prefix'],
  params: (o) => ({ id: o.id ?? o.prefix, enabled }),
});

/**
 * Subcommands that are one request to the extension over the Native Messaging bridge.
 * `needs`: every option is required. `needsOne`: at least one of them is.
 */
export const LIVE_COMMANDS = {
  bookmarks: {
    delete: remove('bookmarks.delete'),
    move: move('bookmarks.move'),
  },
  space: {
    create: {
      method: 'space.create',
      needs: ['name'],
      params: (o) => ({
        name: o.name,
        ...optional('hue', o.hue === undefined ? undefined : finite(o.hue)),
        ...optional('icon', o.icon),
      }),
    },
    rename: {
      method: 'space.rename',
      needs: ['space', 'name'],
      params: (o) => ({ space: o.space, name: o.name }),
    },
    theme: {
      method: 'space.theme',
      needs: ['space'],
      params: (o) => {
        if (o.hue === undefined && o.icon === undefined)
          throw new CliError('INVALID_ARGUMENT', 'space theme requires --hue and/or --icon.');
        return {
          space: o.space,
          ...optional('hue', o.hue === undefined ? undefined : finite(o.hue)),
          ...optional('icon', o.icon),
        };
      },
    },
    delete: {
      method: 'space.delete',
      needs: ['space'],
      params: (o) => ({ space: o.space, dryRun: Boolean(o['dry-run']) }),
    },
  },
  pin: {
    add: {
      method: 'pin.add',
      needs: ['space', 'url'],
      params: (o) => ({ space: o.space, url: o.url, title: o.title, folder: o.folder }),
    },
    rename: rename('pin.rename'),
    move: move('pin.move'),
    delete: remove('pin.delete'),
  },
  folder: {
    create: {
      method: 'folder.create',
      needs: ['space', 'title'],
      params: (o) => ({ space: o.space, title: o.title, parent: o.parent }),
    },
    rename: rename('folder.rename'),
    delete: remove('folder.delete'),
  },
  favorite: {
    add: {
      method: 'favorite.add',
      needs: ['url'],
      params: (o) => ({ url: o.url, title: o.title }),
    },
    delete: {
      method: 'favorite.delete',
      needsOne: ['id', 'url'],
      params: (o) => ({ id: o.id, url: o.url }),
    },
  },
  'site-search': {
    list: { method: 'siteSearch.list' },
    add: {
      method: 'siteSearch.add',
      needs: ['prefix', 'label', 'url'],
      params: (o) => ({
        prefix: o.prefix,
        label: o.label,
        urlTemplate: o.url,
        accent: o.accent,
      }),
    },
    edit: {
      method: 'siteSearch.edit',
      needs: ['prefix'],
      params: (o) => ({
        prefix: o.prefix,
        newPrefix: o['new-prefix'],
        label: o.label,
        urlTemplate: o.url,
        accent: o.accent,
      }),
    },
    delete: {
      method: 'siteSearch.delete',
      needsOne: ['prefix', 'id'],
      params: (o) => ({ prefix: o.prefix, id: o.id }),
    },
    enable: setSiteSearch(true),
    disable: setSiteSearch(false),
  },
};

const allOf = new Intl.ListFormat('en', { type: 'conjunction' });
const oneOf = new Intl.ListFormat('en', { type: 'disjunction' });
const flags = (names) => names.map((name) => `--${name}`);

/** The bridge request for `arcline <command> <sub>`; throws what the user has to correct. */
export function liveRequest(command, sub, options) {
  const subcommands = LIVE_COMMANDS[command];
  if (!Object.hasOwn(subcommands, sub)) {
    // `bookmarks tree` is not here: it can also read the file.
    const names = [...(command === 'bookmarks' ? ['tree'] : []), ...Object.keys(subcommands)];
    throw new CliError(
      'INVALID_ARGUMENT',
      `Unknown ${command} subcommand: ${sub}. Use ${oneOf.format(names)}.`,
    );
  }
  const { method, needs = [], needsOne, params } = subcommands[sub];
  if (needs.some((name) => !options[name]))
    throw new CliError(
      'INVALID_ARGUMENT',
      `${command} ${sub} requires ${allOf.format(flags(needs))}.`,
    );
  if (needsOne && !needsOne.some((name) => options[name]))
    throw new CliError(
      'INVALID_ARGUMENT',
      `${command} ${sub} requires ${oneOf.format(flags(needsOne))}.`,
    );
  return { method, params: params?.(options) };
}
