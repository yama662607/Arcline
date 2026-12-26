import {
  Action,
  ActionPanel,
  closeMainWindow,
  Color,
  getPreferenceValues,
  Icon,
  List,
  showToast,
  Toast,
} from '@raycast/api';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  activateBrowser,
  buildWebSearchUrl,
  faviconForUrl,
  getBrowserAppName,
  type HistoryMatch,
  loadArclineWorkspace,
  matchSiteSearch,
  normalizeUrlInput,
  normalizeUrlKey,
  openOrFocusUrl,
  openUrlInBrowser,
  type RaycastPreferences,
  SEARCH_ENGINE_TEMPLATES,
  searchBrowserHistory,
} from './lib/arcline';
import {
  addFavoriteLive,
  deletePinLive,
  focusLiveTab,
  type LiveBrowserTab,
  listLiveTabs,
  switchArclineSpace,
} from './lib/bridge';

export default function SearchArclineCommand() {
  const prefs = getPreferenceValues<RaycastPreferences>();
  const [searchText, setSearchText] = useState('');
  const [spaceFilter, setSpaceFilter] = useState('all');
  const [historyItems, setHistoryItems] = useState<HistoryMatch[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [liveTabs, setLiveTabs] = useState<LiveBrowserTab[] | null>(null);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);

  const workspace = useMemo(() => loadArclineWorkspace(prefs), [prefs, workspaceVersion]);

  const refreshLiveTabs = useCallback(async () => {
    const tabs = await listLiveTabs();
    setLiveTabs(tabs);
  }, []);

  useEffect(() => {
    void refreshLiveTabs();
  }, [refreshLiveTabs]);

  useEffect(() => {
    let cancelled = false;
    setLoadingHistory(true);
    const timer = setTimeout(() => {
      void searchBrowserHistory(searchText, 25, prefs).then((rows) => {
        if (!cancelled) {
          setHistoryItems(rows);
          setLoadingHistory(false);
        }
      });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchText, prefs]);

  const query = searchText.trim();
  const needle = query.toLowerCase();

  const openUrlKeys = useMemo(() => {
    const set = new Set<string>();
    for (const tab of liveTabs ?? []) set.add(normalizeUrlKey(tab.url));
    return set;
  }, [liveTabs]);

  const matchingTabs = useMemo(() => {
    if (!liveTabs) return [];
    return liveTabs
      .filter(
        (tab) =>
          !needle ||
          tab.title.toLowerCase().includes(needle) ||
          tab.url.toLowerCase().includes(needle),
      )
      .slice(0, 20);
  }, [liveTabs, needle]);

  const matchingFavorites = useMemo(() => {
    const filtered = workspace.favorites.filter(
      (f) =>
        !needle ||
        f.title.toLowerCase().includes(needle) ||
        f.url.toLowerCase().includes(needle) ||
        (f.alias?.toLowerCase().includes(needle) ?? false),
    );
    if (!needle) return filtered;
    return [...filtered].sort((a, b) => {
      const aExact = a.alias?.toLowerCase() === needle ? 1 : 0;
      const bExact = b.alias?.toLowerCase() === needle ? 1 : 0;
      return bExact - aExact;
    });
  }, [workspace.favorites, needle]);

  const matchingPins = useMemo(() => {
    const spaces =
      spaceFilter === 'all'
        ? workspace.spaces
        : workspace.spaces.filter((sp) => sp.name === spaceFilter);
    const allPins = spaces.flatMap((sp) => sp.items);
    return allPins
      .filter(
        (p) =>
          !needle ||
          p.title.toLowerCase().includes(needle) ||
          p.url.toLowerCase().includes(needle) ||
          (p.spaceName ?? '').toLowerCase().includes(needle) ||
          p.folderPath.some((f) => f.toLowerCase().includes(needle)),
      )
      .slice(0, 40);
  }, [workspace.spaces, spaceFilter, needle]);

  const siteMatch = useMemo(
    () => matchSiteSearch(searchText, workspace.customSiteSearches),
    [searchText, workspace.customSiteSearches],
  );
  const directUrl = useMemo(() => (query ? normalizeUrlInput(query) : null), [query]);

  const openTarget = async (url: string, forceNewTab = false) => {
    try {
      await closeMainWindow();
      if (forceNewTab) {
        await openUrlInBrowser(url, prefs.browser);
      } else {
        await openOrFocusUrl(url, prefs.browser, liveTabs);
      }
    } catch (err) {
      await showToast({
        style: Toast.Style.Failure,
        title: 'Failed to open URL',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const focusTab = async (tab: LiveBrowserTab) => {
    await closeMainWindow();
    const ok = await focusLiveTab(tab.id);
    if (ok) {
      await activateBrowser(prefs.browser);
      return;
    }
    await openUrlInBrowser(tab.url, prefs.browser);
  };

  const handleSwitchSpace = async (spaceName: string) => {
    const ok = await switchArclineSpace(spaceName);
    if (ok) {
      await closeMainWindow();
      await activateBrowser(prefs.browser);
      return;
    }
    await showToast({
      style: Toast.Style.Failure,
      title: 'Live Bridge not connected',
      message: 'Run `arcline bridge install` and reload Arcline to switch Spaces live.',
    });
  };

  const handlePromoteFavorite = async (url: string, title: string) => {
    const ok = await addFavoriteLive(url, title);
    if (ok) {
      await showToast({ style: Toast.Style.Success, title: 'Added to Favorites', message: title });
      setWorkspaceVersion((v) => v + 1);
      return;
    }
    await showToast({
      style: Toast.Style.Failure,
      title: 'Live Bridge not connected',
      message: 'Run `arcline bridge install` to add Favorites directly from Raycast.',
    });
  };

  const handleDeletePin = async (id: string, title: string) => {
    const ok = await deletePinLive(id);
    if (ok) {
      await showToast({ style: Toast.Style.Success, title: 'Removed pin', message: title });
      setWorkspaceVersion((v) => v + 1);
      return;
    }
    await showToast({
      style: Toast.Style.Failure,
      title: 'Live Bridge not connected',
      message: 'Run `arcline bridge install` to edit pins live from Raycast.',
    });
  };

  return (
    <List
      filtering={false}
      isLoading={loadingHistory}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Search Open Tabs, Favorites, Space Pins, History — or gh / yt / wiki / gpt…"
      searchBarAccessory={
        workspace.spaces.length > 0 ? (
          <List.Dropdown tooltip="Filter by Space" value={spaceFilter} onChange={setSpaceFilter}>
            <List.Dropdown.Item title="All Spaces" value="all" icon={Icon.AppWindowSidebarLeft} />
            <List.Dropdown.Section title="Spaces">
              {workspace.spaces.map((sp) => (
                <List.Dropdown.Item key={sp.name} title={sp.name} value={sp.name} />
              ))}
            </List.Dropdown.Section>
          </List.Dropdown>
        ) : undefined
      }
      throttle
    >
      {siteMatch && (
        <List.Section title="Site Search">
          <List.Item
            icon={{ source: Icon.MagnifyingGlass, tintColor: Color.Blue }}
            title={`Search ${siteMatch.site.label} for "${siteMatch.term}"`}
            subtitle={siteMatch.site.prefix}
            accessories={[{ tag: { value: siteMatch.site.label, color: Color.Blue } }]}
            actions={
              <ActionPanel>
                <Action
                  title={`Search ${siteMatch.site.label}`}
                  onAction={() =>
                    void openTarget(
                      siteMatch.site.urlTemplate.replace('%s', encodeURIComponent(siteMatch.term)),
                      true,
                    )
                  }
                />
              </ActionPanel>
            }
          />
        </List.Section>
      )}

      {directUrl && (
        <List.Section title="Go to URL">
          <List.Item
            icon={faviconForUrl(directUrl, Icon.Globe)}
            title={`Open ${directUrl}`}
            actions={
              <ActionPanel>
                <Action title="Open URL" onAction={() => void openTarget(directUrl, true)} />
                <Action.CopyToClipboard content={directUrl} />
              </ActionPanel>
            }
          />
        </List.Section>
      )}

      {matchingTabs.length > 0 && (
        <List.Section title="Open Tabs" subtitle={`${matchingTabs.length} live`}>
          {matchingTabs.map((tab) => (
            <List.Item
              key={`tab-${tab.id}`}
              icon={faviconForUrl(tab.url, Icon.Globe)}
              title={tab.title}
              subtitle={tab.url}
              accessories={[
                ...(tab.audible && !tab.muted
                  ? [{ icon: { source: Icon.SpeakerOn, tintColor: Color.Green } }]
                  : []),
                {
                  tag: {
                    value: tab.active ? 'Active Tab' : 'Switch to Tab ↗',
                    color: tab.active ? Color.Green : Color.Blue,
                  },
                },
              ]}
              actions={
                <ActionPanel>
                  <Action
                    title="Switch to Tab"
                    icon={Icon.ArrowRight}
                    onAction={() => void focusTab(tab)}
                  />
                  <Action
                    title="Add to Favorites"
                    icon={Icon.Star}
                    shortcut={{ modifiers: ['cmd'], key: 'f' }}
                    onAction={() => void handlePromoteFavorite(tab.url, tab.title)}
                  />
                  <Action.CopyToClipboard title="Copy URL" content={tab.url} />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      )}

      <List.Section title="Global Favorites" subtitle={String(matchingFavorites.length)}>
        {matchingFavorites.map((fav) => {
          const isOpen = openUrlKeys.has(normalizeUrlKey(fav.url));
          const accessories: List.Item.Accessory[] = [];
          if (fav.alias) {
            accessories.push({ tag: { value: `@${fav.alias}`, color: Color.Blue } });
          }
          if (isOpen) {
            accessories.push({ tag: { value: 'Open ↗', color: Color.Green } });
          } else {
            accessories.push({ tag: 'Favorite' });
          }
          return (
            <List.Item
              key={`fav-${fav.id}`}
              icon={faviconForUrl(fav.url, Icon.Star)}
              title={fav.title}
              subtitle={fav.url}
              accessories={accessories}
              actions={
                <ActionPanel>
                  <Action
                    title={isOpen ? 'Switch to Open Tab' : 'Open in Browser'}
                    onAction={() => void openTarget(fav.url)}
                  />
                  {isOpen && (
                    <Action
                      title="Open in New Tab"
                      icon={Icon.Plus}
                      shortcut={{ modifiers: ['cmd', 'shift'], key: 'o' }}
                      onAction={() => void openTarget(fav.url, true)}
                    />
                  )}
                  <Action.CreateQuicklink
                    title="Create Quicklink (Assign Raycast Shortcut)"
                    shortcut={{ modifiers: ['cmd'], key: 'l' }}
                    quicklink={{
                      name: fav.title,
                      link: fav.url,
                      application: getBrowserAppName(prefs.browser),
                    }}
                  />
                  <Action.CopyToClipboard title="Copy URL" content={fav.url} />
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>

      <List.Section title="Space Pinned Tabs" subtitle={String(matchingPins.length)}>
        {matchingPins.map((pin) => {
          const { spaceName } = pin;
          const isOpen = openUrlKeys.has(normalizeUrlKey(pin.url));
          return (
            <List.Item
              key={`pin-${pin.id}`}
              icon={faviconForUrl(pin.url, Icon.Pin)}
              title={pin.title}
              subtitle={pin.folderPath.length > 0 ? pin.folderPath.join(' / ') : pin.url}
              accessories={[
                ...(isOpen ? [{ tag: { value: 'Open ↗', color: Color.Green } }] : []),
                ...(pin.spaceName ? [{ tag: { value: pin.spaceName, color: Color.Purple } }] : []),
              ]}
              actions={
                <ActionPanel>
                  <Action
                    title={isOpen ? 'Switch to Open Tab' : 'Open in Browser'}
                    onAction={() => void openTarget(pin.url)}
                  />
                  {spaceName && (
                    <Action
                      title={`Switch to Space "${spaceName}"`}
                      icon={Icon.AppWindowSidebarLeft}
                      shortcut={{ modifiers: ['cmd', 'shift'], key: 's' }}
                      onAction={() => void handleSwitchSpace(spaceName)}
                    />
                  )}
                  <Action
                    title="Add to Favorites"
                    icon={Icon.Star}
                    shortcut={{ modifiers: ['cmd'], key: 'f' }}
                    onAction={() => void handlePromoteFavorite(pin.url, pin.title)}
                  />
                  <Action
                    title="Remove Pin"
                    icon={Icon.Trash}
                    style={Action.Style.Destructive}
                    shortcut={{ modifiers: ['ctrl'], key: 'x' }}
                    onAction={() => void handleDeletePin(pin.id, pin.title)}
                  />
                  <Action.CopyToClipboard title="Copy URL" content={pin.url} />
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>

      <List.Section title="Browser History" subtitle={String(historyItems.length)}>
        {historyItems.map((h) => (
          <List.Item
            key={`hist-${h.url}`}
            icon={faviconForUrl(h.url, Icon.Clock)}
            title={h.title || h.url}
            subtitle={h.url}
            accessories={[{ text: `${h.visitCount} visits` }]}
            actions={
              <ActionPanel>
                <Action title="Open in Browser" onAction={() => void openTarget(h.url)} />
                <Action
                  title="Add to Favorites"
                  icon={Icon.Star}
                  shortcut={{ modifiers: ['cmd'], key: 'f' }}
                  onAction={() => void handlePromoteFavorite(h.url, h.title || h.url)}
                />
                <Action.CopyToClipboard title="Copy URL" content={h.url} />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>

      {query && !siteMatch && (
        <List.Section title="Web Search">
          <List.Item
            icon={Icon.MagnifyingGlass}
            title={`Search ${SEARCH_ENGINE_TEMPLATES[prefs.searchEngine].label} for "${query}"`}
            actions={
              <ActionPanel>
                <Action
                  title="Search Web"
                  onAction={() =>
                    void openTarget(buildWebSearchUrl(prefs.searchEngine, query), true)
                  }
                />
              </ActionPanel>
            }
          />
        </List.Section>
      )}
    </List>
  );
}
