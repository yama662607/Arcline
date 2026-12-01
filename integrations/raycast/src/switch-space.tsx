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
import { useMemo } from 'react';
import { activateBrowser, loadArclineWorkspace, type RaycastPreferences } from './lib/arcline';
import { switchArclineSpace } from './lib/bridge';

export default function SwitchSpaceCommand() {
  const prefs = getPreferenceValues<RaycastPreferences>();
  const workspace = useMemo(() => loadArclineWorkspace(prefs), [prefs]);

  const handleSwitch = async (spaceName: string) => {
    const ok = await switchArclineSpace(spaceName);
    if (ok) {
      await closeMainWindow();
      await activateBrowser(prefs.browser);
      return;
    }
    await showToast({
      style: Toast.Style.Failure,
      title: 'Live Bridge not connected',
      message: 'Run `arcline bridge install` and reload Arcline in your browser.',
    });
  };

  return (
    <List searchBarPlaceholder="Switch to an Arcline Space…">
      {workspace.spaces.length === 0 ? (
        <List.EmptyView
          icon={Icon.AppWindowSidebarLeft}
          title="No Arcline Spaces found"
          description="Open Arcline in your browser first, or check Browser/Profile preferences."
        />
      ) : (
        <List.Section title="Switch Space" subtitle={String(workspace.spaces.length)}>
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
                  <Action
                    title={`Switch to "${space.name}"`}
                    icon={Icon.ArrowRight}
                    onAction={() => void handleSwitch(space.name)}
                  />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      )}
    </List>
  );
}
