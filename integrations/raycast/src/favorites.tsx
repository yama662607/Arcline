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
import { useEffect, useMemo, useState } from 'react';
import {
  faviconForUrl,
  getBrowserAppName,
  loadArclineWorkspace,
  normalizeUrlKey,
  openOrFocusUrl,
  openUrlInBrowser,
  type RaycastPreferences,
} from './lib/arcline';
import { deleteFavoriteLive, type LiveBrowserTab, listLiveTabs } from './lib/bridge';

export default function FavoritesCommand() {
  const prefs = getPreferenceValues<RaycastPreferences>();
  const [version, setVersion] = useState(0);
  const [liveTabs, setLiveTabs] = useState<LiveBrowserTab[] | null>(null);
  const workspace = useMemo(() => loadArclineWorkspace(prefs), [prefs, version]);
  const browserApp = getBrowserAppName(prefs.browser);

  useEffect(() => {
    void listLiveTabs().then(setLiveTabs);
  }, []);

  const openKeys = useMemo(() => {
    const set = new Set<string>();
    for (const tab of liveTabs ?? []) set.add(normalizeUrlKey(tab.url));
    return set;
  }, [liveTabs]);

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
        title: 'Failed to open Favorite',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleRemove = async (id: string, title: string) => {
    const ok = await deleteFavoriteLive(id);
    if (ok) {
      await showToast({ style: Toast.Style.Success, title: 'Removed Favorite', message: title });
      setVersion((v) => v + 1);
      return;
    }
    await showToast({
      style: Toast.Style.Failure,
      title: 'Live Bridge not connected',
      message: 'Run `arcline bridge install` to remove Favorites directly from Raycast.',
    });
  };

  return (
    <List searchBarPlaceholder="Filter Arcline Favorites or create a Raycast Quicklink shortcut…">
      {workspace.favorites.length === 0 ? (
        <List.EmptyView
          icon={Icon.Star}
          title="No Arcline Favorites found"
          description="Add Favorites in Arcline's sidebar and they will appear here automatically."
        />
      ) : (
        <List.Section
          title="Arcline Favorites"
          subtitle={`${workspace.favorites.length} items — Create Quicklink (⌘L) to bind a Raycast Hotkey`}
        >
          {workspace.favorites.map((fav) => {
            const isOpen = openKeys.has(normalizeUrlKey(fav.url));
            return (
              <List.Item
                key={fav.id}
                icon={faviconForUrl(fav.url, Icon.Star)}
                title={fav.title}
                subtitle={fav.url}
                keywords={fav.alias ? [fav.alias] : undefined}
                accessories={[
                  ...(fav.alias ? [{ tag: { value: `@${fav.alias}`, color: Color.Blue } }] : []),
                  ...(isOpen ? [{ tag: { value: 'Open ↗', color: Color.Green } }] : []),
                  { text: browserApp },
                ]}
                actions={
                  <ActionPanel>
                    <Action
                      title={isOpen ? 'Switch to Open Tab' : `Open in ${browserApp}`}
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
                      title="Create Quicklink (Assign Raycast Hotkey)"
                      shortcut={{ modifiers: ['cmd'], key: 'l' }}
                      quicklink={{
                        name: fav.title,
                        link: fav.url,
                        application: browserApp,
                      }}
                    />
                    <Action
                      title="Remove from Favorites"
                      icon={Icon.Trash}
                      style={Action.Style.Destructive}
                      shortcut={{ modifiers: ['ctrl'], key: 'x' }}
                      onAction={() => void handleRemove(fav.id, fav.title)}
                    />
                    <Action.CopyToClipboard title="Copy URL" content={fav.url} />
                  </ActionPanel>
                }
              />
            );
          })}
        </List.Section>
      )}
    </List>
  );
}
