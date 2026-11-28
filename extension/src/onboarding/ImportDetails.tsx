import { BookmarkPlus, ChevronRight, Folder, Link2, Star } from 'lucide-react';
import { countImportedNodes } from '../core/arc-import';
import type { ImportedNode, ImportedSidebar } from '../core/types';
import { useT } from '../sidepanel/i18n';

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function Tree({ nodes, depth = 0 }: { nodes: ReadonlyArray<ImportedNode>; depth?: number }) {
  return (
    <ul className="onb-tree" style={depth > 0 ? { paddingLeft: 18 } : undefined}>
      {nodes.map((node, i) =>
        node.kind === 'folder' ? (
          <li key={`f${i}`}>
            <div className="onb-tree-row">
              <Folder size={14} className="onb-tree-folder" aria-hidden="true" />
              <span className="onb-tree-title">{node.title}</span>
              <span className="onb-tree-meta">{node.children.length}</span>
            </div>
            {node.children.length > 0 && <Tree nodes={node.children} depth={depth + 1} />}
          </li>
        ) : (
          <li key={`p${i}`}>
            <div className="onb-tree-row">
              <Link2 size={13} className="onb-tree-link" aria-hidden="true" />
              <span className="onb-tree-title">{node.title || host(node.url)}</span>
              <span className="onb-tree-host">{host(node.url)}</span>
            </div>
          </li>
        ),
      )}
    </ul>
  );
}

/** Read-only, complete picture of what an Arc import will add: nothing hidden behind options. */
export function ImportDetails({ data }: { data: ImportedSidebar }) {
  const t = useT();
  const { stats } = data;
  const skipped = stats.deduped + stats.skippedEmptyFolders + stats.skippedSearches;

  return (
    <div className="onb-import" data-testid="onboarding-import-details">
      <div className="onb-import-panel">
        {data.favorites.length > 0 && (
          <section className="onb-import-section" aria-labelledby="onb-import-favs">
            <h2 id="onb-import-favs" className="onb-import-heading">
              <Star size={14} aria-hidden="true" />
              <span>{t('onboarding.import.stat.favorites')}</span>
              <span className="onb-tree-meta">{data.favorites.length}</span>
            </h2>
            <ul className="onb-fav-list">
              {data.favorites.map((fav, i) => (
                <li key={i} className="onb-fav" title={fav.url}>
                  {fav.title || host(fav.url)}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="onb-import-section" aria-labelledby="onb-import-spaces">
          <h2 id="onb-import-spaces" className="onb-import-heading">
            <span>{t('onboarding.import.stat.spaces')}</span>
            <span className="onb-tree-meta">{data.spaces.length}</span>
          </h2>
          <div className="onb-space-list">
            {data.spaces.map((space, i) => {
              const counts = countImportedNodes(space.pinned);
              return (
                <details key={i} className="onb-space" open={i === 0}>
                  <summary>
                    <ChevronRight size={15} className="onb-space-chevron" aria-hidden="true" />
                    <span
                      className="onb-space-dot"
                      style={
                        space.hue !== undefined
                          ? { background: `oklch(0.66 0.15 ${space.hue})` }
                          : undefined
                      }
                    />
                    <span className="onb-space-name">{space.name}</span>
                    <span className="onb-tree-meta">
                      {t('onboarding.import.spaceMeta', {
                        pins: counts.pins,
                        folders: counts.folders,
                      })}
                    </span>
                  </summary>
                  {space.pinned.length > 0 ? (
                    <Tree nodes={space.pinned} />
                  ) : (
                    <p className="onb-tree-empty">{t('onboarding.import.emptySpace')}</p>
                  )}
                </details>
              );
            })}
          </div>
        </section>
      </div>

      {skipped > 0 && (
        <p className="onb-hint onb-hint-narrow" data-testid="onboarding-import-skipped">
          {t('onboarding.import.skipped', {
            deduped: stats.deduped,
            empty: stats.skippedEmptyFolders,
            searches: stats.skippedSearches,
          })}
        </p>
      )}
      <p className="onb-import-destination" data-testid="onboarding-import-destination">
        <BookmarkPlus size={15} aria-hidden="true" />
        <span>{t('onboarding.import.destination')}</span>
      </p>
    </div>
  );
}
