/** Synthetic StorableSidebar.json with a duplicate, an empty folder and a saved search (no personal data). */
export function createSampleArcSidebarJson(): Record<string, unknown> {
  return {
    sidebar: {
      containers: [
        {
          topAppsContainerIDs: ['top-apps'],
          spaces: [
            {
              id: 'sp-eng',
              title: 'Engineering',
              containerIDs: ['pinned', 'sp-eng-pinned'],
              customInfo: {
                iconType: { icon: 'code' },
                windowTheme: {
                  primaryColorPalette: {
                    midTone: { red: 0.25, green: 0.45, blue: 0.92 },
                  },
                },
              },
            },
            {
              id: 'sp-design',
              title: 'Design Studio',
              containerIDs: ['pinned', 'sp-design-pinned'],
              customInfo: {
                iconType: { icon: 'sparkles' },
                windowTheme: {
                  primaryColorPalette: {
                    midTone: { red: 0.72, green: 0.38, blue: 0.86 },
                  },
                },
              },
            },
            {
              id: 'sp-read',
              title: 'Reading & Notes',
              containerIDs: ['pinned', 'sp-read-pinned'],
              customInfo: {
                iconType: { icon: 'book' },
                windowTheme: {
                  primaryColorPalette: {
                    midTone: { red: 0.22, green: 0.68, blue: 0.52 },
                  },
                },
              },
            },
          ],
          items: [
            {
              id: 'top-apps',
              childrenIds: ['fav-gh', 'fav-linear', 'fav-figma', 'fav-notion'],
            },
            {
              id: 'fav-gh',
              title: 'GitHub',
              data: { tab: { savedURL: 'https://github.com', savedTitle: 'GitHub' } },
            },
            {
              id: 'fav-linear',
              title: 'Linear',
              data: { tab: { savedURL: 'https://linear.app', savedTitle: 'Linear' } },
            },
            {
              id: 'fav-figma',
              title: 'Figma',
              data: { tab: { savedURL: 'https://www.figma.com', savedTitle: 'Figma' } },
            },
            {
              id: 'fav-notion',
              title: 'Notion',
              data: { tab: { savedURL: 'https://www.notion.so', savedTitle: 'Notion' } },
            },
            {
              id: 'sp-eng-pinned',
              childrenIds: ['f-docs', 'p-vite', 'p-search', 'f-empty'],
            },
            {
              id: 'f-docs',
              title: 'Core Docs',
              childrenIds: ['p-ts', 'p-mdn', 'p-ts-dup'],
              data: { list: {} },
            },
            {
              id: 'p-ts',
              title: 'TypeScript Handbook',
              data: {
                tab: {
                  savedURL: 'https://www.typescriptlang.org/docs/',
                  savedTitle: 'TypeScript Handbook',
                },
              },
            },
            {
              id: 'p-ts-dup',
              title: 'TypeScript Handbook',
              data: {
                tab: {
                  savedURL: 'https://www.typescriptlang.org/docs/',
                  savedTitle: 'TypeScript Handbook',
                },
              },
            },
            {
              id: 'p-mdn',
              title: 'MDN Web Docs',
              data: {
                tab: { savedURL: 'https://developer.mozilla.org/', savedTitle: 'MDN Web Docs' },
              },
            },
            {
              id: 'p-vite',
              title: 'Vite Guide',
              data: { tab: { savedURL: 'https://vite.dev/guide/', savedTitle: 'Vite Guide' } },
            },
            {
              id: 'p-search',
              title: 'chrome mv3 sidebar - Google Search',
              data: {
                tab: {
                  savedURL: 'https://www.google.com/search?q=chrome+mv3+sidebar',
                  savedTitle: 'chrome mv3 sidebar - Google Search',
                },
              },
            },
            {
              id: 'f-empty',
              title: 'Old Empty Folder',
              childrenIds: [],
              data: { list: {} },
            },
            {
              id: 'sp-design-pinned',
              childrenIds: ['f-tokens', 'p-oklch'],
            },
            {
              id: 'f-tokens',
              title: 'UI Systems',
              childrenIds: ['p-tailwind', 'p-lucide'],
              data: { list: {} },
            },
            {
              id: 'p-tailwind',
              title: 'Tailwind CSS',
              data: { tab: { savedURL: 'https://tailwindcss.com/', savedTitle: 'Tailwind CSS' } },
            },
            {
              id: 'p-lucide',
              title: 'Lucide Icons',
              data: { tab: { savedURL: 'https://lucide.dev/', savedTitle: 'Lucide Icons' } },
            },
            {
              id: 'p-oklch',
              title: 'OKLCH Color Picker',
              data: { tab: { savedURL: 'https://oklch.com/', savedTitle: 'OKLCH Color Picker' } },
            },
            {
              id: 'sp-read-pinned',
              childrenIds: ['p-webdev', 'p-hn'],
            },
            {
              id: 'p-webdev',
              title: 'web.dev',
              data: { tab: { savedURL: 'https://web.dev/', savedTitle: 'web.dev' } },
            },
            {
              id: 'p-hn',
              title: 'Hacker News',
              data: {
                tab: { savedURL: 'https://news.ycombinator.com/', savedTitle: 'Hacker News' },
              },
            },
          ],
        },
      ],
    },
  };
}
