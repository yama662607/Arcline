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
  activateBrowser,
  type ArclineLinkItem,
  type ArclineSpaceSummary,
  faviconForUrl,
  loadArclineWorkspace,
  openOrFocusUrl,
  type RaycastPreferences,
} from './lib/arcline';
import {
  addFavoriteLive,
  deletePinLive,
  type LiveBrowserTab,
  listLiveTabs,
  switchArclineSpace,
} from './lib/bridge';

function groupByFolder(items: readonly ArclineLinkItem[]): Array<[string, ArclineLinkItem[]]> {
  const groups = new Map<string, ArclineLinkItem[]>();
  for (const item of items) {
    const key = item.folderPath.length > 0 ? item.folderPath.join(' / ') : '';
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.entries()];
}

function SpaceDetailList({
  space,
  prefs,
  liveTabs,
  onMutate,
}: {
  space: ArclineSpaceSummary;
  prefs: RaycastPreferences;
  liveTabs: LiveBrowserTab[] | null;
  onMutate: () => void;
}) {
  const sections = useMemo(() => groupByFolder(space.items), [space.items]);

  const openUrl = async (url: string) => {
    try {
      await closeMainWindow();
      await openOrFocusUrl(url, prefs.browser, liveTabs);
    } catch (err) {
      await showToast({
        style: Toast.Style.Failure,
        title: 'Failed to open link',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleSwitchHere = async () => {
    const ok = await switchArclineSpace(space.name);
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

  return (
    <List navigationTitle={space.name} searchBarPlaceholder={`Search pins in ${space.name}…`}>
      {sections.map(([folderName, items]) => (
        <List.Section
          key={folderName || '__root__'}
          title={folderName || 'Pinned Tabs'}
          subtitle={String(items.length)}
        >
          {items.map((item) => (
            <List.Item
              key={item.id}
              icon={faviconForUrl(item.url, Icon.Bookmark)}
              title={item.title}
              subtitle={item.url}
              actions={
                <ActionPanel>
                  <Action title="Open in Browser" onAction={() => void openUrl(item.url)} />
                  <Action
                    title={`Switch to Space "${space.name}"`}
                    icon={Icon.AppWindowSidebarLeft}
                    shortcut={{ modifiers: ['cmd', 'shift'], key: 's' }}
                    onAction={() => void handleSwitchHere()}
                  />
                  <Action
                    title="Add to Favorites"
                    icon={Icon.Star}
                    shortcut={{ modifiers: ['cmd'], key: 'f' }}
                    onAction={async () => {
                      const ok = await addFavoriteLive(item.url, item.title);
                      if (ok) {
                        await showToast({
                          style: Toast.Style.Success,
                          title: 'Added to Favorites',
                          message: item.title,
                        });
                        onMutate();
                      } else {
                        await showToast({
                          style: Toast.Style.Failure,
                          title: 'Live Bridge not connected',
                          message: 'Run `arcline bridge install` to add Favorites live.',
                        });
                      }
                    }}
                  />
                  <Action
                    title="Remove Pin"
                    icon={Icon.Trash}
                    style={Action.Style.Destructive}
                    shortcut={{ modifiers: ['ctrl'], key: 'x' }}
                    onAction={async () => {
                      const ok = await deletePinLive(item.id);
                      if (ok) {
                        await showToast({
                          style: Toast.Style.Success,
                          title: 'Removed pin',
                          message: item.title,
                        });
                        onMutate();
                      } else {
                        await showToast({
                          style: Toast.Style.Failure,
                          title: 'Live Bridge not connected',
                          message: 'Run `arcline bridge install` to edit pins live.',
                        });
                      }
                    }}
                  />
                  <Action.CopyToClipboard title="Copy URL" content={item.url} />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      ))}
    </List>
  );
}

export default function BrowseSpacesCommand() {
  const prefs = getPreferenceValues<RaycastPreferences>();
  const [version, setVersion] = useState(0);
  const [liveTabs, setLiveTabs] = useState<LiveBrowserTab[] | null>(null);
  const workspace = useMemo(() => loadArclineWorkspace(prefs), [prefs, version]);

  useEffect(() => {
    void listLiveTabs().then(setLiveTabs);
  }, []);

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

  return (
    <List searchBarPlaceholder="Filter Arcline Spaces…">
      <List.Section title="Spaces" subtitle={String(workspace.spaces.length)}>
        {workspace.spaces.map((space) => (
          <List.Item
            key={space.name}
            icon={{ source: Icon.AppWindowSidebarLeft, tintColor: Color.Blue }}
            title={space.name}
            accessories={[
              { tag: `${space.pinCount} pins` },
              ...(space.folderCount > 0 ? [{ tag: `${space.folderCount} folders` }] : []),
            ]}
            actions={
              <ActionPanel>
                <Action.Push
                  title="Browse Space Pins"
                  icon={Icon.Folder}
                  target={
                    <SpaceDetailList
                      space={space}
                      prefs={prefs}
                      liveTabs={liveTabs}
                      onMutate={() => setVersion((v) => v + 1)}
                    />
                  }
                />
                <Action
                  title={`Switch to Space "${space.name}"`}
                  icon={Icon.ArrowRight}
                  shortcut={{ modifiers: ['cmd'], key: 'return' }}
                  onAction={() => void handleSwitchSpace(space.name)}
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>

      {workspace.favorites.length > 0 && (
        <List.Section title="Global Favorites" subtitle={String(workspace.favorites.length)}>
          {workspace.favorites.map((fav) => (
            <List.Item
              key={fav.id}
              icon={faviconForUrl(fav.url, Icon.Star)}
              title={fav.title}
              subtitle={fav.url}
              actions={
                <ActionPanel>
                  <Action
                    title="Open in Browser"
                    onAction={async () => {
                      await closeMainWindow();
                      await openOrFocusUrl(fav.url, prefs.browser, liveTabs);
                    }}
                  />
                  <Action.CopyToClipboard title="Copy URL" content={fav.url} />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      )}
    </List>
  );
}
