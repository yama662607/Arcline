// Reads and validates a Chrome Web Store submission folder.
//
// Folder format (default: release/cws-listing/, gitignored):
//
//   listing.json                 optional settings, see DEFAULT_SETTINGS
//   <lang>/description.txt       detailed description for that store language (en, ja, ...)
//   <lang>/screenshots/*.png     1–5 screenshots, 1280x800 or 640x400, uploaded in file-name order
//   global/screenshots/*.png     optional; the "all languages" screenshots (default: the default language's)
//   global/promo-small.png       optional small promo tile, 440x280
//   global/promo-marquee.png     optional marquee promo tile, 1400x560
//
// The package is release/arcline-<manifest version>-cws.zip unless listing.json names another.

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DEFAULT_SETTINGS = {
  /** Publisher id and item id, as in the dashboard URL /devconsole/<publisherId>/<itemId>/edit. */
  publisherId: '511efaa5-cd8c-4a6d-a395-8823526153cf',
  itemId: 'jplgpgpmmnenggkbjjiokhpnpajlcgdp',
  /** Language the dashboard shows first; also the source of global screenshots. */
  defaultLanguage: 'en',
  /** Publish automatically once the review passes (the submit dialog checkbox). */
  autoPublish: true,
  /** Package zip, relative to the repo root. Default: release/arcline-<version>-cws.zip. */
  package: null,
};

const SCREENSHOT_SIZES = ['1280x800', '640x400'];
const DESCRIPTION_LIMIT = 16000;

function imageInfo(path) {
  const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', path], {
    encoding: 'utf8',
  });
  const value = (key) => out.match(new RegExp(`${key}: (\\S+)`))?.[1];
  return {
    size: `${value('pixelWidth')}x${value('pixelHeight')}`,
    hasAlpha: value('hasAlpha') === 'yes',
  };
}

function checkImage(path, sizes, problems) {
  const { size, hasAlpha } = imageInfo(path);
  if (!sizes.includes(size)) problems.push(`${path}: ${size}, expected ${sizes.join(' or ')}`);
  if (hasAlpha) problems.push(`${path}: has an alpha channel; the store wants 24-bit PNG or JPEG`);
}

function listImages(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /\.(png|jpe?g)$/i.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((name) => join(dir, name));
}

/**
 * Loads the folder and returns everything the dashboard needs, or throws with every problem found.
 * @param {{ repoRoot: string, dir: string, manifestVersion: string }} options
 */
export function loadListing({ repoRoot, dir, manifestVersion }) {
  const problems = [];
  if (!existsSync(dir)) throw new Error(`Submission folder not found: ${dir}`);

  const settingsPath = join(dir, 'listing.json');
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, 'utf8')) : {}),
  };

  const packagePath = resolve(
    repoRoot,
    settings.package ?? `release/arcline-${manifestVersion}-cws.zip`,
  );
  if (!existsSync(packagePath)) problems.push(`Package not found: ${packagePath} (run just package)`);

  const languages = readdirSync(dir)
    .filter((name) => name !== 'global' && statSync(join(dir, name)).isDirectory())
    .sort((a, b) => (a === settings.defaultLanguage ? -1 : b === settings.defaultLanguage ? 1 : a.localeCompare(b)))
    .map((lang) => {
      const descriptionPath = join(dir, lang, 'description.txt');
      const description = existsSync(descriptionPath)
        ? readFileSync(descriptionPath, 'utf8').replace(/\s+$/, '')
        : '';
      if (!description) problems.push(`${descriptionPath}: missing or empty`);
      if (description.length > DESCRIPTION_LIMIT) {
        problems.push(`${descriptionPath}: ${description.length} chars, limit ${DESCRIPTION_LIMIT}`);
      }
      // 1.0.4 was rejected for "excessive keywords" over a list like "gh, yt, wiki, gpt, pplx, g".
      const keywordRun = description.match(/(?:\b[A-Za-z0-9][\w.+-]{0,5}(?:, |、)){4,}[A-Za-z0-9][\w.+-]{0,5}\b/);
      if (keywordRun) {
        problems.push(
          `${descriptionPath}: "${keywordRun[0]}" reads as a keyword list, which the store rejects as spam`,
        );
      }
      if (/`|\*\*/.test(description)) {
        problems.push(`${descriptionPath}: contains Markdown (\` or **); the store shows it literally`);
      }
      const screenshots = listImages(join(dir, lang, 'screenshots'));
      if (screenshots.length === 0 || screenshots.length > 5) {
        problems.push(`${join(dir, lang, 'screenshots')}: ${screenshots.length} images, need 1–5`);
      }
      for (const file of screenshots) checkImage(file, SCREENSHOT_SIZES, problems);
      return { lang, description, screenshots };
    });

  if (!languages.some((l) => l.lang === settings.defaultLanguage)) {
    problems.push(`No folder for the default language "${settings.defaultLanguage}"`);
  }

  const globalScreenshots = listImages(join(dir, 'global', 'screenshots'));
  for (const file of globalScreenshots) checkImage(file, SCREENSHOT_SIZES, problems);
  if (globalScreenshots.length > 5) problems.push('global/screenshots: more than 5 images');

  const promoSmall = join(dir, 'global', 'promo-small.png');
  const promoMarquee = join(dir, 'global', 'promo-marquee.png');
  if (existsSync(promoSmall)) checkImage(promoSmall, ['440x280'], problems);
  if (existsSync(promoMarquee)) checkImage(promoMarquee, ['1400x560'], problems);

  if (problems.length > 0) {
    throw new Error(`The submission folder has problems:\n- ${problems.join('\n- ')}`);
  }

  return {
    settings,
    packagePath,
    languages,
    globalScreenshots:
      globalScreenshots.length > 0
        ? globalScreenshots
        : languages.find((l) => l.lang === settings.defaultLanguage).screenshots,
    promoSmall: existsSync(promoSmall) ? promoSmall : null,
    promoMarquee: existsSync(promoMarquee) ? promoMarquee : null,
  };
}

/** Text between a `**Label**` line and the next `---` or `## ` line, with Markdown code marks removed. */
function sectionAfter(markdown, labelPattern) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => labelPattern.test(line));
  if (start === -1) throw new Error(`CHROMEWEBSTORE.md: no line matching ${labelPattern}`);
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '---' || line.startsWith('## ')) break;
    body.push(line);
  }
  return `${body.join('\n').replace(/`/g, '').trim()}\n`;
}

/** Repo-relative image paths from the CHROMEWEBSTORE.md assets table, per column (3 = EN, 4 = JA). */
function tableImages(markdown, rowPattern, column) {
  return markdown
    .split('\n')
    .filter((line) => rowPattern.test(line))
    .map((line) => line.split('|').map((cell) => cell.trim())[column + 1].replace(/`/g, ''));
}

/**
 * Writes the submission folder from CHROMEWEBSTORE.md (descriptions) and the image paths in its
 * assets table. Global screenshots fall back to the default language, so none are written.
 */
export function prepareFromDocs({ repoRoot, dir }) {
  const markdown = readFileSync(join(repoRoot, 'CHROMEWEBSTORE.md'), 'utf8');
  const descriptions = {
    en: sectionAfter(markdown, /^\*\*Detailed Description\*\*/),
    ja: sectionAfter(markdown, /^\*\*詳細な説明\*\*/),
  };
  const columns = { en: 3, ja: 4 };
  const keep = existsSync(join(dir, 'listing.json')) ? readFileSync(join(dir, 'listing.json')) : null;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'global'), { recursive: true });
  if (keep) writeFileSync(join(dir, 'listing.json'), keep);

  for (const [lang, description] of Object.entries(descriptions)) {
    mkdirSync(join(dir, lang, 'screenshots'), { recursive: true });
    writeFileSync(join(dir, lang, 'description.txt'), description);
    tableImages(markdown, /^\| Screenshot \d/, columns[lang]).forEach((rel, index) => {
      const name = rel.split('/').pop().replace(/^arcline-/, '');
      copyFileSync(join(repoRoot, rel), join(dir, lang, 'screenshots', `${index + 1}-${name}`));
    });
  }
  const [promo] = tableImages(markdown, /^\| Small Promo Tile/, columns.en);
  if (promo) copyFileSync(join(repoRoot, promo), join(dir, 'global', 'promo-small.png'));
}
