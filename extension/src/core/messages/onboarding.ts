export const onboardingEn = {
  // Chrome
  'onboarding.header.title': 'Start Guide',
  'onboarding.language.label': 'Language',
  'onboarding.language.auto': 'Auto',
  'onboarding.language.en': 'English',
  'onboarding.language.ja': '日本語',
  'onboarding.nav.back': 'Back',
  'onboarding.nav.next': 'Next',
  'onboarding.nav.skip': 'Skip',
  'onboarding.nav.finish': 'Start using Arcline',
  'onboarding.nav.progress': 'Step {current} of {total}',

  // Welcome
  'onboarding.welcome.title': 'Welcome to Arcline',
  'onboarding.welcome.subtitle': 'Have you been using Arc?',
  'onboarding.welcome.arc': 'Yes, bring my Arc over',
  'onboarding.welcome.fresh': 'No, start fresh',

  // Arc import
  'onboarding.import.title': 'Import from Arc',
  'onboarding.import.subtitle': 'Click the button, then press these keys in the dialog.',
  'onboarding.import.open': 'Open',
  'onboarding.import.pick': 'Choose Arc data',
  'onboarding.import.why':
    'The button copies where Arc keeps its settings file. The keys paste that location to open the file.',
  'onboarding.import.ready': 'Ready to import this.',
  'onboarding.import.action': 'Import',
  'onboarding.import.importing': 'Importing…',
  'onboarding.import.another': 'Choose another file',
  'onboarding.import.done': 'Imported.',
  'onboarding.import.error.format': "This isn't Arc's StorableSidebar.json.",
  'onboarding.import.error.json': 'Could not read that file.',
  'onboarding.import.error.failed': 'Import failed. Please try again.',
  'onboarding.import.stat.spaces': 'Spaces',
  'onboarding.import.stat.favorites': 'Favorites',
  'onboarding.import.spaceMeta': '{pins} pins · {folders} folders',
  'onboarding.import.emptySpace': 'No pinned tabs',
  'onboarding.import.destination':
    'Everything is added to your bookmarks under “Other bookmarks / Arcline”. Your existing bookmarks stay as they are.',
  'onboarding.import.skipped':
    'Left out automatically: {deduped} duplicates, {empty} empty folders, {searches} search results.',
  // Shared with Settings → Import
  'onboarding.import.copyAndPick': 'Copy path & choose file',
  'onboarding.import.where.finder':
    'In the file picker, press ⌘⇧G → ⌘V → Enter to jump straight to it.',
  'onboarding.import.where.explorer':
    'Paste the path into the File name box in the picker, then press Enter.',
  'onboarding.import.sample.banner':
    'Sample preview — see how Spaces, folders and automatic cleanup look before choosing your real file.',
  'onboarding.import.preview.spaces': 'Spaces',
  'onboarding.import.preview.pins': 'Pinned tabs',
  'onboarding.import.preview.folders': 'Folders',
  'onboarding.import.preview.favorites': 'Favorites',
  'onboarding.import.preview.selectSpaces': 'Spaces to import ({selected} / {total})',
  'onboarding.import.preview.selectAll': 'Select all',
  'onboarding.import.preview.deselectAll': 'Deselect all',
  'onboarding.import.preview.toggleSpace': 'Include Space {name}',
  'onboarding.import.preview.spaceFolders': '{count} folders',
  'onboarding.import.preview.emptySpace': 'No pinned items in this Space',
  'onboarding.import.preview.tidy':
    'Auto-cleaned: skipped {deduped} duplicates, {empty} empty folders, and {searches} search URLs.',
  'onboarding.import.preview.spacePins': '{count} pins',

  // Left edge
  'onboarding.edge.title': 'Move to the left edge',
  'onboarding.edge.subtitle':
    'Try it right here—the sidebar slides in from the left edge of this screen.',
  'onboarding.edge.tried': 'That’s it! Move away and it hides again.',

  // Command Bar
  'onboarding.shortcut.title': 'Give ⌘T to Arcline',
  'onboarding.shortcut.subtitle':
    'Two settings, and ⌘T opens the Command Bar instantly—without a new tab flashing first.',
  'onboarding.shortcut.step1': 'In Brave’s shortcuts, remove ⌘T from “New tab”.',
  'onboarding.shortcut.step2':
    'In extension shortcuts, set ⌘T for “Open Arcline Command Bar from anywhere” (scope: In Brave).',
  'onboarding.shortcut.open1': 'Brave shortcuts',
  'onboarding.shortcut.open2': 'Extension shortcuts',
  'onboarding.shortcut.bound': '⌘T now opens Arcline’s Command Bar.',
  'onboarding.shortcut.pending': '⌘T isn’t assigned to Arcline yet.',
  'onboarding.shortcut.undo': 'To undo, add ⌘T back to “New tab” in Brave’s shortcuts.',
  'onboarding.command.title': '{keys} opens the Command Bar',
  'onboarding.command.subtitle': 'Search tabs, history and the web in one place.',
  'onboarding.command.placeholder': 'Try typing “gh react”',
  'onboarding.command.try': 'Open the Command Bar',
  'onboarding.command.flicker': 'Make ⌘T open it instantly, without the flash',

  // Brave tidy-up (Brave only)
  'onboarding.brave.title': 'Set up Brave',
  'onboarding.brave.subtitle':
    'Set these six and Brave’s own tab bar disappears, leaving just Arcline—like Arc.',
  'onboarding.brave.open': 'Open Brave settings',
  'onboarding.brave.copied': 'Couldn’t open it. The URL is copied—paste it into the address bar.',
  'onboarding.brave.tabs': 'Tabs',
  'onboarding.brave.verticalTabs': 'Use vertical tabs',
  'onboarding.brave.hideCollapsed': 'Hide completely when minimized',
  'onboarding.brave.showRight': 'Show on the right',
  'onboarding.brave.sidebar': 'Sidebar',
  'onboarding.brave.showSidebar': 'Show Sidebar',
  'onboarding.brave.never': 'Never',
  'onboarding.brave.panelPosition': 'Side panel position',
  'onboarding.brave.left': 'Left',
  'onboarding.brave.on': 'On',
  'onboarding.brave.collapse': 'Collapse the vertical tab bar',

  // Done
  'onboarding.done.title': 'You’re all set',
  'onboarding.done.edge': 'Left edge',
  'onboarding.done.edgeLabel': 'Show the sidebar',
  'onboarding.done.commandLabel': 'Command Bar',
  'onboarding.done.toggleLabel': 'Toggle the sidebar',
  'onboarding.done.ai.title': 'Let AI organize it',
  'onboarding.done.ai.body':
    'With the CLI and Agent Skill, AI agents can look through and tidy your Spaces, pins and history.',
  'onboarding.done.raycast.title': 'Raycast extension',
  'onboarding.done.raycast.body': 'Search Arcline and open new tabs from any app.',
  'onboarding.done.guide.title': 'Guide',
  'onboarding.done.guide.body': 'Everything Arcline can do. Open it anytime from Settings.',
} as const;

export const onboardingJa: Record<keyof typeof onboardingEn, string> = {
  // Chrome
  'onboarding.header.title': 'スタートガイド',
  'onboarding.language.label': '言語',
  'onboarding.language.auto': '自動',
  'onboarding.language.en': 'English',
  'onboarding.language.ja': '日本語',
  'onboarding.nav.back': '戻る',
  'onboarding.nav.next': '次へ',
  'onboarding.nav.skip': 'スキップ',
  'onboarding.nav.finish': 'Arcline を使い始める',
  'onboarding.nav.progress': 'ステップ {current} / {total}',

  // Welcome
  'onboarding.welcome.title': 'Arcline へようこそ',
  'onboarding.welcome.subtitle': 'これまで Arc を使っていましたか？',
  'onboarding.welcome.arc': 'はい、Arc から移行する',
  'onboarding.welcome.fresh': 'いいえ、新しく始める',

  // Arc import
  'onboarding.import.title': 'Arc から取り込む',
  'onboarding.import.subtitle': 'ボタンを押したら、開いた画面で次のキーを順に押します。',
  'onboarding.import.open': '開く',
  'onboarding.import.pick': 'Arc のデータを選ぶ',
  'onboarding.import.why':
    'ボタンを押すと、Arc の設定ファイルの場所がコピーされます。キー操作は、その場所を貼り付けてファイルを開くためのものです。',
  'onboarding.import.ready': 'この内容で取り込みます。',
  'onboarding.import.action': '取り込む',
  'onboarding.import.importing': '取り込み中…',
  'onboarding.import.another': '別のファイルを選ぶ',
  'onboarding.import.done': '取り込みました。',
  'onboarding.import.error.format': 'Arc の StorableSidebar.json ではないようです。',
  'onboarding.import.error.json': 'ファイルを読み込めませんでした。',
  'onboarding.import.error.failed': '取り込みに失敗しました。もう一度お試しください。',
  'onboarding.import.stat.spaces': 'Space',
  'onboarding.import.stat.favorites': 'お気に入り',
  'onboarding.import.spaceMeta': 'ピン {pins} · フォルダ {folders}',
  'onboarding.import.emptySpace': 'ピン留めはありません',
  'onboarding.import.destination':
    '取り込んだ内容は、ブックマークの「その他のブックマーク / Arcline」の中に追加されます。今あるブックマークはそのままです。',
  'onboarding.import.skipped':
    '重複 {deduped} 件・空のフォルダ {empty} 個・検索結果 {searches} 件は自動で除外します。',
  // 設定 → インポートと共有
  'onboarding.import.copyAndPick': 'パスをコピーしてファイルを選択',
  'onboarding.import.where.finder': 'ファイル選択画面で ⌘⇧G → ⌘V → Enter を押すとすぐ開けます。',
  'onboarding.import.where.explorer':
    'ファイル選択画面の「ファイル名」欄にパスを貼り付けて Enter を押してください。',
  'onboarding.import.sample.banner':
    'サンプルプレビュー — 実際のファイルを選ぶ前に、Space・フォルダ構成や自動整理の動作を体験できます。',
  'onboarding.import.preview.spaces': 'Space',
  'onboarding.import.preview.pins': 'ピン留め',
  'onboarding.import.preview.folders': 'フォルダ',
  'onboarding.import.preview.favorites': 'お気に入り',
  'onboarding.import.preview.selectSpaces': '取り込む Space を選択 ({selected} / {total})',
  'onboarding.import.preview.selectAll': 'すべて選択',
  'onboarding.import.preview.deselectAll': 'すべて解除',
  'onboarding.import.preview.toggleSpace': 'Space「{name}」を取り込む',
  'onboarding.import.preview.spaceFolders': 'フォルダ {count} 個',
  'onboarding.import.preview.emptySpace': 'この Space にピン留めはありません',
  'onboarding.import.preview.tidy':
    '自動整理: 重複 {deduped} 件、空フォルダ {empty} 個、検索 URL {searches} 件を除外しました。',
  'onboarding.import.preview.spacePins': 'ピン {count} 件',

  // Left edge
  'onboarding.edge.title': '左端にカーソルを寄せる',
  'onboarding.edge.subtitle': 'この画面の左端に寄せると、サイドバーが現れます。',
  'onboarding.edge.tried': 'できました！ カーソルを離すと隠れます。',

  // Command Bar
  'onboarding.shortcut.title': '⌘T を Arcline に割り当てる',
  'onboarding.shortcut.subtitle':
    '2 つ設定すると、⌘T で新しいタブを経由せず、すぐにコマンドバーが開きます。',
  'onboarding.shortcut.step1': 'Brave のショートカット設定で、「新しいタブ」から ⌘T を外す',
  'onboarding.shortcut.step2':
    '拡張機能のショートカット設定で、「どこからでも Arcline コマンドバーを開く」に ⌘T を割り当てる（範囲は「Brave 内」）',
  'onboarding.shortcut.open1': 'Brave のショートカット',
  'onboarding.shortcut.open2': '拡張機能のショートカット',
  'onboarding.shortcut.bound': '⌘T でコマンドバーが開くようになりました',
  'onboarding.shortcut.pending': 'まだ ⌘T は Arcline に割り当てられていません。',
  'onboarding.shortcut.undo':
    '元に戻すときは、Brave のショートカット設定で「新しいタブ」に ⌘T を登録し直します。',
  'onboarding.command.title': '{keys} でコマンドバー',
  'onboarding.command.subtitle': 'タブ・履歴・Web をまとめて検索できます。',
  'onboarding.command.placeholder': '「gh react」と入力してみてください',
  'onboarding.command.try': 'コマンドバーを開く',
  'onboarding.command.flicker': '⌘T でちらつかずに開く設定',

  // Brave tidy-up (Brave only)
  'onboarding.brave.title': 'Brave の画面を整える',
  'onboarding.brave.subtitle':
    'この 6 つを設定すると、Brave のタブバーが消えて Arc と同じ画面になります。',
  'onboarding.brave.open': 'Brave の設定を開く',
  'onboarding.brave.copied':
    '開けませんでした。URL をコピーしたので、アドレスバーに貼り付けてください。',
  'onboarding.brave.tabs': 'タブ',
  'onboarding.brave.verticalTabs': '垂直タブを使用',
  'onboarding.brave.hideCollapsed': '最小化時に完全に隠す',
  'onboarding.brave.showRight': '右側に表示',
  'onboarding.brave.sidebar': 'サイドバー',
  'onboarding.brave.showSidebar': 'サイドバーを表示',
  'onboarding.brave.never': '表示しない',
  'onboarding.brave.panelPosition': 'サイドパネルの位置',
  'onboarding.brave.left': '左',
  'onboarding.brave.on': 'オン',
  'onboarding.brave.collapse': '縦タブバーを折りたたむ',

  // Done
  'onboarding.done.title': '準備ができました',
  'onboarding.done.edge': '左端',
  'onboarding.done.edgeLabel': 'サイドバーを表示',
  'onboarding.done.commandLabel': 'コマンドバー',
  'onboarding.done.toggleLabel': 'サイドバーの開閉',
  'onboarding.done.ai.title': 'AI に整理してもらう',
  'onboarding.done.ai.body':
    'CLI と Agent Skill を使うと、AI エージェントが Space・ピン・履歴を調べて整理できます。',
  'onboarding.done.raycast.title': 'Raycast 拡張',
  'onboarding.done.raycast.body': 'どのアプリからでも、Arcline の検索や新規タブを開けます。',
  'onboarding.done.guide.title': '使い方',
  'onboarding.done.guide.body': 'できることの一覧です。設定画面からいつでも開けます。',
};
