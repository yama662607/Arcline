import {
  Archive,
  ArrowDown,
  Bot,
  Check,
  Command,
  Copy,
  ExternalLink,
  FolderPlus,
  MessageSquare,
  Palette,
  PanelLeft,
  Plus,
  RotateCcw,
  Settings,
  Settings2,
  Undo2,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { SITE_SEARCHES } from '../core/command-bar';
import type { LanguagePreference } from '../core/types';
import {
  BRAVE_EXT_SHORTCUTS_URL,
  BRAVE_SHORTCUTS_URL,
  copyText,
  DOC_LINKS,
  detectBrave,
  FEEDBACK_FORM_URL,
  getCommandKeys,
  isMacPlatform,
  newTabKeys,
  openBrowserPage,
  SHORTCUTS_URL,
} from '../onboarding/platform';
import { Keycaps, Segmented } from '../onboarding/ui';
import { useAppearance } from '../onboarding/useAppearance';
import { useI18n } from '../sidepanel/i18n';
import { cliSkillPrompt, extensionVersion, raycastPrompt } from './agentPrompt';
import '../onboarding/onboarding.css';
import './guide.css';

const SECTIONS = [
  { id: 'basics', key: 'guide.basics.title' },
  { id: 'spaces', key: 'guide.spaces.title' },
  { id: 'pins', key: 'guide.pins.title' },
  { id: 'temp', key: 'guide.temp.title' },
  { id: 'command', key: 'guide.command.title' },
  { id: 'flicker', key: 'guide.flicker.title' },
  { id: 'tools', key: 'guide.tools.title' },
  { id: 'help', key: 'guide.help.title' },
] as const;

type CommandName =
  | 'toggle-sidebar'
  | 'next-space'
  | 'previous-space'
  | 'toggle-pin'
  | 'open-tab-switcher';

/** Real bindings from chrome.commands, so the guide never shows a key that isn't assigned. */
function useCommandKeys(): Partial<Record<CommandName, string[]>> {
  const [keys, setKeys] = useState<Partial<Record<CommandName, string[]>>>({});
  useEffect(() => {
    let active = true;
    const names: CommandName[] = [
      'toggle-sidebar',
      'next-space',
      'previous-space',
      'toggle-pin',
      'open-tab-switcher',
    ];
    void Promise.all(names.map((n) => getCommandKeys(n))).then((list) => {
      if (!active) return;
      setKeys(Object.fromEntries(names.map((n, i) => [n, list[i] ?? []])));
    });
    return () => {
      active = false;
    };
  }, []);
  return keys;
}

/**
 * The sidebar's own icons, shown inline where the guide names a button. Copy marks them as
 * [token]; keep these in sync with SpaceSwitcher / PinnedTree / TemporaryTabs.
 */
const INLINE_ICONS = {
  plus: Plus,
  palette: Palette,
  folderPlus: FolderPlus,
  archive: Archive,
  settings: Settings,
  dock: PanelLeft,
} as const;

function withIcons(text: string): ReactNode {
  return text.split(/(\[[a-zA-Z]+\])/).map((part, i) => {
    const token = part.match(/^\[([a-zA-Z]+)\]$/)?.[1];
    if (!token) return part;
    if (token === 'clear') {
      return (
        <span key={i} className="gd-ico gd-ico-text">
          <ArrowDown size={11} strokeWidth={2.2} aria-hidden="true" />
          Clear
        </span>
      );
    }
    const Icon = INLINE_ICONS[token as keyof typeof INLINE_ICONS];
    if (!Icon) return part;
    return (
      <span key={i} className="gd-ico" role="img" aria-label={token}>
        <Icon size={13} strokeWidth={1.9} aria-hidden="true" />
      </span>
    );
  });
}

/** Copies one set of AI-agent setup instructions and flashes a confirmation. */
function CopyPromptButton({ text, testId }: { text: string; testId: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(text)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };
  return (
    <button
      type="button"
      className="onb-btn onb-btn-accent"
      data-testid={testId}
      onClick={() => void copy()}
    >
      {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      <span>{copied ? t('guide.tools.copied') : t('guide.tools.copy')}</span>
    </button>
  );
}

function scrollToSection(id: string, smooth = true) {
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
}

function Section({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="gd-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="gd-h2">
        {title}
      </h2>
      {lead && <p className="gd-lead">{lead}</p>}
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: { label: string; body: string; keys?: ReactNode }[] }) {
  return (
    <dl className="gd-rows">
      {rows.map((row) => (
        <div key={row.label} className="gd-row">
          <dt>{row.label}</dt>
          <dd>
            <span>{withIcons(row.body)}</span>
            {row.keys && <span className="gd-row-keys">{row.keys}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function GuideApp() {
  const { t, lang, preference, setPreference } = useI18n();
  useAppearance('welcome');
  const mac = isMacPlatform();
  const keys = useCommandKeys();
  const [isBrave, setIsBrave] = useState(false);
  useEffect(() => {
    void detectBrave().then(setIsBrave);
  }, []);

  // Deep links (guide.html#tools) arrive before React renders the target, so scroll once mounted.
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id) requestAnimationFrame(() => scrollToSection(id, false));
  }, []);

  const shortcut = (name: CommandName) => {
    const k = keys[name];
    if (!k) return undefined;
    return k.length > 0 ? (
      <Keycaps keys={k} />
    ) : (
      <span className="gd-muted">{t('guide.unassigned')}</span>
    );
  };

  const toggleKeys = keys['toggle-sidebar'];

  return (
    <div className="onb-root" data-testid="guide-root">
      <div className="onb-bg" aria-hidden="true" />
      <div className="gd-shell">
        <header className="onb-topbar">
          <div className="onb-brand">
            <span className="onb-logo" aria-hidden="true">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              >
                <path d="M4.5 19C5 9 9 4.5 12 4.5S19 9 19.5 19" />
                <path d="M9 19c.3-4 1.4-6.5 3-6.5s2.7 2.5 3 6.5" opacity="0.6" />
              </svg>
            </span>
            <span>Arcline</span>
            <span className="gd-muted">{t('guide.header')}</span>
          </div>
          <Segmented<LanguagePreference>
            label={t('onboarding.language.label')}
            value={preference}
            onChange={(value) => void setPreference(value)}
            options={[
              { value: 'auto', label: t('onboarding.language.auto') },
              { value: 'en', label: t('onboarding.language.en') },
              { value: 'ja', label: t('onboarding.language.ja') },
            ]}
          />
        </header>

        <div className="gd-hero">
          <h1 className="onb-title">{t('guide.title')}</h1>
          <p className="onb-subtitle">{t('guide.subtitle')}</p>
        </div>

        <div className="gd-layout">
          <nav className="gd-toc" aria-label={t('guide.toc')}>
            <ol>
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      history.replaceState(null, '', `#${s.id}`);
                      scrollToSection(s.id);
                    }}
                  >
                    {t(s.key)}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <main className="gd-content">
            <Section id="basics" title={t('guide.basics.title')}>
              <ul className="gd-basics">
                <li className="gd-basic">
                  <span className="onb-keycap" aria-hidden="true">
                    <PanelLeft size={17} />
                    <span>{t('guide.basics.edge.key')}</span>
                  </span>
                  <strong>{t('guide.basics.edge.title')}</strong>
                  <span>{t('guide.basics.edge.body')}</span>
                </li>
                <li className="gd-basic">
                  <Keycaps keys={newTabKeys(mac)} />
                  <strong>{t('guide.basics.command.title')}</strong>
                  <span>{t('guide.basics.command.body')}</span>
                </li>
                <li className="gd-basic">
                  {toggleKeys && toggleKeys.length > 0 ? (
                    <Keycaps keys={toggleKeys} />
                  ) : (
                    <span className="gd-muted">{toggleKeys ? t('guide.unassigned') : ''}</span>
                  )}
                  <strong>{t('guide.basics.toggle.title')}</strong>
                  <span>{withIcons(t('guide.basics.toggle.body'))}</span>
                </li>
              </ul>
            </Section>

            <Section id="spaces" title={t('guide.spaces.title')} lead={t('guide.spaces.lead')}>
              <Rows
                rows={[
                  { label: t('guide.spaces.create.label'), body: t('guide.spaces.create.body') },
                  {
                    label: t('guide.spaces.switch.label'),
                    body: t('guide.spaces.switch.body'),
                    // No key by default: say so once, not on each side of a slash.
                    keys:
                      keys['previous-space']?.length || keys['next-space']?.length ? (
                        <>
                          {shortcut('previous-space')}
                          <span className="gd-key-sep" aria-hidden="true">
                            /
                          </span>
                          {shortcut('next-space')}
                        </>
                      ) : (
                        shortcut('next-space')
                      ),
                  },
                  {
                    label: t('guide.spaces.tabs.label'),
                    body: t('guide.spaces.tabs.body'),
                    keys: shortcut('open-tab-switcher'),
                  },
                  { label: t('guide.spaces.theme.label'), body: t('guide.spaces.theme.body') },
                ]}
              />
            </Section>

            <Section id="pins" title={t('guide.pins.title')} lead={t('guide.pins.lead')}>
              <Rows
                rows={[
                  {
                    label: t('guide.pins.pin.label'),
                    body: t('guide.pins.pin.body'),
                    keys: shortcut('toggle-pin'),
                  },
                  { label: t('guide.pins.folder.label'), body: t('guide.pins.folder.body') },
                  { label: t('guide.pins.favorite.label'), body: t('guide.pins.favorite.body') },
                ]}
              />
            </Section>

            <Section id="temp" title={t('guide.temp.title')} lead={t('guide.temp.lead')}>
              <Rows
                rows={[
                  { label: t('guide.temp.clear.label'), body: t('guide.temp.clear.body') },
                  { label: t('guide.temp.auto.label'), body: t('guide.temp.auto.body') },
                  { label: t('guide.temp.restore.label'), body: t('guide.temp.restore.body') },
                ]}
              />
            </Section>

            <Section
              id="command"
              title={t('guide.command.title')}
              lead={t('guide.command.lead', { keys: newTabKeys(mac).join(mac ? '' : '+') })}
            >
              <Rows
                rows={[
                  { label: t('guide.command.site.label'), body: t('guide.command.site.body') },
                  { label: t('guide.command.web.label'), body: t('guide.command.web.body') },
                  { label: t('guide.command.move.label'), body: t('guide.command.move.body') },
                ]}
              />
              <ul className="gd-chips" data-testid="guide-site-searches">
                {SITE_SEARCHES.map((site) => (
                  <li key={site.id} className="gd-chip">
                    <code>{site.prefix}</code>
                    <span>{site.label}</span>
                  </li>
                ))}
              </ul>
            </Section>

            <Section id="flicker" title={t('guide.flicker.title')} lead={t('guide.flicker.lead')}>
              {isBrave ? (
                <>
                  <ol className="gd-steps">
                    <li>
                      <span className="onb-num">1</span>
                      <div>
                        <p>{t('guide.flicker.step1')}</p>
                        <button
                          type="button"
                          className="onb-btn onb-btn-soft"
                          data-testid="guide-open-brave-shortcuts"
                          onClick={() => void openBrowserPage(BRAVE_SHORTCUTS_URL)}
                        >
                          <Settings2 size={15} aria-hidden="true" />
                          <span>{t('guide.flicker.openBrave')}</span>
                        </button>
                      </div>
                    </li>
                    <li>
                      <span className="onb-num">2</span>
                      <div>
                        <p>{t('guide.flicker.step2')}</p>
                        <button
                          type="button"
                          className="onb-btn onb-btn-soft"
                          data-testid="guide-open-ext-shortcuts"
                          onClick={() => void openBrowserPage(BRAVE_EXT_SHORTCUTS_URL)}
                        >
                          <Settings2 size={15} aria-hidden="true" />
                          <span>{t('guide.flicker.openExt')}</span>
                        </button>
                      </div>
                    </li>
                  </ol>
                  <p className="gd-note">
                    <Undo2 size={14} aria-hidden="true" />
                    <span>{t('guide.flicker.undo')}</span>
                  </p>
                </>
              ) : (
                <div className="gd-steps-single">
                  <p>{t('guide.flicker.chrome')}</p>
                  <button
                    type="button"
                    className="onb-btn onb-btn-soft"
                    onClick={() => void openBrowserPage(SHORTCUTS_URL)}
                  >
                    <Settings2 size={15} aria-hidden="true" />
                    <span>{t('guide.flicker.openExt')}</span>
                  </button>
                </div>
              )}
            </Section>

            <Section id="tools" title={t('guide.tools.title')} lead={t('guide.tools.lead')}>
              <div className="gd-cards">
                <article id="ai" className="gd-card">
                  <Bot size={22} className="gd-card-icon" aria-hidden="true" />
                  <h3>{t('guide.tools.ai.title')}</h3>
                  <p>{t('guide.tools.ai.body')}</p>
                  <p className="gd-muted">{t('guide.tools.ai.how')}</p>
                  <div className="gd-actions">
                    <CopyPromptButton
                      text={cliSkillPrompt(lang, extensionVersion())}
                      testId="guide-copy-cli-prompt"
                    />
                    <a
                      className="onb-btn onb-btn-ghost"
                      href={DOC_LINKS.ai[lang]}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                      <span>{t('guide.tools.more')}</span>
                    </a>
                  </div>
                </article>
                <article id="raycast" className="gd-card">
                  <Command size={22} className="gd-card-icon" aria-hidden="true" />
                  <h3>{t('guide.tools.raycast.title')}</h3>
                  <p>{t('guide.tools.raycast.body')}</p>
                  <p className="gd-muted">{t('guide.tools.raycast.how')}</p>
                  <div className="gd-actions">
                    <CopyPromptButton
                      text={raycastPrompt(lang, extensionVersion())}
                      testId="guide-copy-raycast-prompt"
                    />
                    <a
                      className="onb-btn onb-btn-ghost"
                      href={DOC_LINKS.raycast[lang]}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                      <span>{t('guide.tools.more')}</span>
                    </a>
                  </div>
                </article>
              </div>
            </Section>

            <Section id="help" title={t('guide.help.title')}>
              <Rows
                rows={[
                  { label: t('guide.help.noSidebar.q'), body: t('guide.help.noSidebar.a') },
                  { label: t('guide.help.internal.q'), body: t('guide.help.internal.a') },
                ]}
              />
              <div className="gd-actions">
                <a className="onb-btn onb-btn-soft" href="onboarding.html">
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>{t('guide.help.startGuide')}</span>
                </a>
                <a
                  className="onb-btn onb-btn-ghost"
                  href={FEEDBACK_FORM_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageSquare size={15} aria-hidden="true" />
                  <span>{t('guide.help.feedback')}</span>
                </a>
              </div>
            </Section>
          </main>
        </div>
      </div>
    </div>
  );
}
