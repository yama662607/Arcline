import {
  Action,
  ActionPanel,
  Clipboard,
  Form,
  getPreferenceValues,
  popToRoot,
  showToast,
  Toast,
} from '@raycast/api';
import { useEffect, useMemo, useState } from 'react';
import {
  addPinToSpaceBookmarks,
  getActiveBrowserTab,
  loadArclineWorkspace,
  normalizeUrlInput,
  type RaycastPreferences,
} from './lib/arcline';
import { addFavoriteLive, addPinLive } from './lib/bridge';

const FAVORITES_TARGET = '__favorites__';

export default function AddPinCommand() {
  const prefs = getPreferenceValues<RaycastPreferences>();
  const workspace = useMemo(() => loadArclineWorkspace(prefs), [prefs]);

  const [target, setTarget] = useState(workspace.spaces[0]?.name ?? 'Main');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [folderPath, setFolderPath] = useState('');

  // Auto-prefill from active browser tab, or clipboard URL when browser tab is unavailable
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const activeTab = await getActiveBrowserTab(prefs.browser);
      if (!cancelled && activeTab) {
        setUrl(activeTab.url);
        setTitle(activeTab.title);
        return;
      }
      const clip = await Clipboard.readText();
      const normalized = clip ? normalizeUrlInput(clip) : null;
      if (!cancelled && normalized) {
        setUrl(normalized);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [prefs.browser]);

  const isFavorite = target === FAVORITES_TARGET;

  const handleSubmit = async () => {
    const cleanUrl = normalizeUrlInput(url);
    if (!cleanUrl) {
      await showToast({
        style: Toast.Style.Failure,
        title: 'Invalid URL',
        message: 'Please enter a valid http:// or https:// URL.',
      });
      return;
    }

    try {
      if (isFavorite) {
        const ok = await addFavoriteLive(cleanUrl, title.trim() || undefined);
        if (!ok) {
          throw new Error(
            'Live Bridge is not connected. Run `arcline bridge install` to add Favorites from Raycast.',
          );
        }
        await showToast({
          style: Toast.Style.Success,
          title: 'Added to Arcline Favorites',
          message: title.trim() || cleanUrl,
        });
        await popToRoot();
        return;
      }

      // Prefer live Native Bridge so running browsers reflect the new pin immediately
      const liveResult = await addPinLive({
        space: target,
        url: cleanUrl,
        title: title.trim() || undefined,
        folder: folderPath.trim() || undefined,
      });
      if (!liveResult) {
        addPinToSpaceBookmarks({ spaceName: target, url: cleanUrl, title, folderPath }, prefs);
      }

      await showToast({
        style: Toast.Style.Success,
        title: liveResult ? 'Pinned to Arcline (Live)' : 'Pinned to Arcline',
        message: `${title.trim() || cleanUrl} → ${target}`,
      });
      await popToRoot();
    } catch (err) {
      await showToast({
        style: Toast.Style.Failure,
        title: 'Failed to save pin',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={isFavorite ? 'Add to Favorites' : 'Add Pin to Space'}
            onSubmit={() => void handleSubmit()}
          />
        </ActionPanel>
      }
    >
      <Form.Dropdown id="target" title="Destination" value={target} onChange={setTarget}>
        <Form.Dropdown.Section title="Spaces">
          {workspace.spaces.map((sp) => (
            <Form.Dropdown.Item key={sp.name} value={sp.name} title={sp.name} />
          ))}
        </Form.Dropdown.Section>
        <Form.Dropdown.Section title="Global">
          <Form.Dropdown.Item value={FAVORITES_TARGET} title="Global Favorites" />
        </Form.Dropdown.Section>
      </Form.Dropdown>
      <Form.TextField
        id="url"
        title="URL"
        placeholder="https://example.com"
        value={url}
        onChange={setUrl}
      />
      <Form.TextField
        id="title"
        title="Title (optional)"
        placeholder="Auto-filled from active tab"
        value={title}
        onChange={setTitle}
      />
      {!isFavorite && (
        <Form.TextField
          id="folderPath"
          title="Folder Path (optional)"
          placeholder="Engineering/Docs"
          value={folderPath}
          onChange={setFolderPath}
        />
      )}
    </Form>
  );
}
