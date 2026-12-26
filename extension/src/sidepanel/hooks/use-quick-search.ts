import { useEffect, useMemo, useRef, useState } from 'react';
import type { PinnedNode, SidebarState, ArchivedTab } from '../../core/types';
export interface QuickSearchHit {
  key: string;
  kind: 'favorite' | 'pin' | 'tab' | 'archived';
  id: string | number;
  title: string;
  url: string;
  spaceName?: string;
  favIconUrl?: string;
}

function collectPins(nodes: PinnedNode[], spaceName: string): QuickSearchHit[] {
  const hits: QuickSearchHit[] = [];
  for (const n of nodes) {
    if (n.kind === 'pin') {
      hits.push({
        key: `pin-${n.id}`,
        kind: 'pin',
        id: n.id,
        title: n.title,
        url: n.url,
        spaceName,
      });
    } else {
      hits.push(...collectPins(n.children, spaceName));
    }
  }
  return hits;
}

export function useQuickSearch(state: SidebarState, archivedTabs: ArchivedTab[]) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedHitIdx, setSelectedHitIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: QuickSearchHit[] = [];
    for (const fav of state.favorites) {
      if (fav.title.toLowerCase().includes(q) || fav.url.toLowerCase().includes(q)) {
        hits.push({
          key: `fav-${fav.id}`,
          kind: 'favorite',
          id: fav.id,
          title: fav.title,
          url: fav.url,
          spaceName: 'Favorite',
        });
      }
    }
    for (const space of state.spaces) {
      for (const pin of collectPins(space.pinned, space.name)) {
        if (pin.title.toLowerCase().includes(q) || pin.url.toLowerCase().includes(q)) {
          hits.push(pin);
        }
      }
      for (const tid of space.tabIds) {
        const tab = state.tabs.get(tid);
        if (tab && (tab.title.toLowerCase().includes(q) || tab.url.toLowerCase().includes(q))) {
          hits.push({
            key: `tab-${tab.id}`,
            kind: 'tab',
            id: tab.id,
            title: tab.title,
            url: tab.url,
            spaceName: `${space.name} (Open)`,
            favIconUrl: tab.favIconUrl,
          });
        }
      }
    }
    for (const entry of archivedTabs) {
      if (entry.title.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q)) {
        hits.push({
          key: `arc-${entry.id}`,
          kind: 'archived',
          id: entry.id,
          title: entry.title,
          url: entry.url,
          spaceName: 'Archive',
        });
      }
    }
    return hits.slice(0, 30);
  }, [query, state.favorites, state.spaces, state.tabs, archivedTabs]);

  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [searchOpen]);

  return {
    query,
    setQuery,
    searchOpen,
    setSearchOpen,
    selectedHitIdx,
    setSelectedHitIdx,
    searchInputRef,
    searchResults,
  };
}
