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
  'onboarding.import.spaceMeta': 'Pins: {pins} · Folders: {folders}',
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
  'onboarding.import.sample.banner': 'Sample. Your file replaces this.',
  'onboarding.import.preview.spaces': 'Spaces',
  'onboarding.import.preview.pins': 'Pinned tabs',
  'onboarding.import.preview.folders': 'Folders',
  'onboarding.import.preview.favorites': 'Favorites',
  'onboarding.import.preview.selectSpaces': 'Spaces to import ({selected} / {total})',
  'onboarding.import.preview.selectAll': 'Select all',
  'onboarding.import.preview.deselectAll': 'Deselect all',
  'onboarding.import.preview.toggleSpace': 'Include Space {name}',
  'onboarding.import.preview.spaceFolders': 'Folders: {count}',
  'onboarding.import.preview.emptySpace': 'No pinned items in this Space',
  'onboarding.import.preview.tidy':
    'Auto-cleaned: skipped {deduped} duplicates, {empty} empty folders, and {searches} search URLs.',
  'onboarding.import.preview.spacePins': '{count} pins',

  // Left edge
  'onboarding.edge.title': 'Move to the left edge',
  'onboarding.edge.subtitle':
    'Try it right here—the sidebar slides in from the left edge of this screen.',
  'onboarding.edge.tried': 'That’s the sidebar. Move away and it hides again.',
  'onboarding.edge.triedDock':
    'That’s the sidebar. Move away and it hides again; {keys} keeps it open.',

  // Spaces
  'onboarding.spaces.title': 'Sort tabs into Spaces',
  'onboarding.spaces.subtitle':
    'Each Space has its own tabs and pins, so work and the rest stay apart.',
  'onboarding.spaces.subtitleMany': 'Your tabs and pins are split into Spaces.',
  'onboarding.spaces.make':
    'Open the sidebar from the left edge and press + at the bottom right to make a Space.',
  'onboarding.spaces.leave':
    'Open the sidebar from the left edge and click another dot at the bottom to switch Space.',
  'onboarding.spaces.back':
    'Go back to {name}: click its dot at the bottom, or swipe sideways with two fingers over the sidebar.',
  'onboarding.spaces.away':
    'If another page comes to the front, that is fine: click the dot of {name} and you are back here.',
  'onboarding.spaces.tried': 'Done. You can switch Spaces the same way at any time.',
  'onboarding.spaces.pins':
    'To keep a page, drag its tab under the Space name in the sidebar. It stays there as a pin, in that Space.',

  // Command Bar
  'onboarding.shortcut.title': 'Give ⌘T to Arcline',
  'onboarding.shortcut.subtitle':
    'Two settings, and ⌘T opens the Command Bar instantly—without a new tab flashing first.',
  'onboarding.shortcut.step1': 'In Brave’s shortcuts, remove ⌘T from “New tab”.',
  'onboarding.shortcut.step2':
    'In extension shortcuts, set ⌘T for “Open the Arcline Command Bar” (scope: In Brave).',
  'onboarding.shortcut.open1': 'Brave shortcuts',
  'onboarding.shortcut.open2': 'Extension shortcuts',
  'onboarding.shortcut.bound': '⌘T now opens Arcline’s Command Bar.',
  'onboarding.shortcut.pending': '⌘T isn’t assigned to Arcline yet.',
  'onboarding.shortcut.undo': 'To undo, add ⌘T back to “New tab” in Brave’s shortcuts.',
  'onboarding.command.title': '{keys} opens the Command Bar',
  'onboarding.command.subtitle': 'Search tabs, history and the web in one place.',
  'onboarding.command.placeholder': 'Try typing “gh”, then press Tab',
  'onboarding.command.try': 'Open the Command Bar',
  'onboarding.command.flicker': 'Make ⌘T open it instantly, without the flash',

  // Tab Switcher
  'onboarding.switcher.title': '{keys} switches tabs',
  'onboarding.switcher.titleUnbound': 'Switch tabs from the keyboard',
  'onboarding.switcher.subtitle':
    'Hold {mod} and press {key}: your tabs line up, most recent first. Let go of {mod} to jump.',
  'onboarding.switcher.try1': 'Hold {mod} and press {key} here. The list opens.',
  'onboarding.switcher.try2': 'Let go of {mod} to go to another tab, then tap {keys} to come back.',
  'onboarding.switcher.practiceTab': 'Open a tab to try',
  'onboarding.switcher.tried': 'Done. A quick tap always takes you back to the last tab.',
  'onboarding.switcher.more':
    'While the list is open, each {key} goes to the next tab and {close} closes one. Settings can change the keys and turn page pictures off.',
  'onboarding.switcher.moreSpaces':
    'While the list is open, each {key} goes to the next tab and {close} closes one. The rows below show each Space’s tabs. Settings can change the keys and turn page pictures off.',
  'onboarding.switcher.unbound':
    'The Tab Switcher has no shortcut yet. In extension shortcuts, give one to “Open the Arcline Tab Switcher”. Settings can turn its page pictures off.',
  'onboarding.switcher.noReaction':
    'Nothing happening? Another app may be using {keys}. You can pick another key in extension shortcuts.',
  'onboarding.switcher.openShortcuts': 'Extension shortcuts',

  // Brave tidy-up (Brave only)
  'onboarding.brave.title': 'Set up Brave',
  'onboarding.brave.subtitle': 'Set these six and Brave’s tab bar gets out of the way.',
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
  'onboarding.done.title': 'Ready',
  'onboarding.done.edge': 'Left edge',
  'onboarding.done.edgeLabel': 'Show the sidebar',
  'onboarding.done.commandLabel': 'Command Bar',
  'onboarding.done.toggleLabel': 'Toggle the sidebar',
  'onboarding.done.switcherLabel': 'Switch tabs',
  'onboarding.done.ai.title': 'CLI and Agent Skill',
  'onboarding.done.ai.body':
    'With the CLI and Agent Skill, coding agents can read Spaces, pins, and history, and add pins.',
  'onboarding.done.raycast.title': 'Raycast extension',
  'onboarding.done.raycast.body': 'Search Arcline and open new tabs from any app.',
  'onboarding.done.guide.title': 'Guide',
  'onboarding.done.guide.body':
    'Everything Arcline can do. This Start Guide opens again from Settings or the Command Bar.',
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
  'onboarding.welcome.arc': 'Arc から持ってくる',
  'onboarding.welcome.fresh': '空の状態から始める',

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
  'onboarding.import.sample.banner': 'サンプルです。ファイルを選ぶと差し替わります。',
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
  'onboarding.edge.subtitle': 'この画面の左端にカーソルを寄せると、サイドバーが出ます。',
  'onboarding.edge.tried': 'サイドバーが出ました。カーソルを離すと隠れます。',
  'onboarding.edge.triedDock':
    'サイドバーが出ました。カーソルを離すと隠れます。{keys} を押すと、出したままにできます。',

  // Spaces
  'onboarding.spaces.title': 'Space でタブを分ける',
  'onboarding.spaces.subtitle': '仕事用と私用のように、タブとピンを Space ごとに分けられます。',
  'onboarding.spaces.subtitleMany': 'タブとピンは Space ごとに分かれています。',
  'onboarding.spaces.make': '左端からサイドバーを出し、右下の ＋ で Space を作る',
  'onboarding.spaces.leave': '左端からサイドバーを出し、下の点を押して別の Space に切り替える',
  'onboarding.spaces.back':
    '下の点を押すか、サイドバーの上で 2 本指で左右にスワイプして {name} に戻る',
  'onboarding.spaces.away':
    '別のページが前に出ても大丈夫です。{name} の点を押すと、このページに戻ります。',
  'onboarding.spaces.tried': 'できました。Space はいつでも同じ方法で切り替えられます。',
  'onboarding.spaces.pins':
    'よく使うページは、タブをサイドバーの Space 名の下へドラッグすると、ピンとして残せます。ピンも Space ごとに分かれます。',

  // Command Bar
  'onboarding.shortcut.title': '⌘T を Arcline に割り当てる',
  'onboarding.shortcut.subtitle':
    '2 つ設定すると、⌘T で新しいタブを経由せず、すぐにコマンドバーが開きます。',
  'onboarding.shortcut.step1': 'Brave のショートカット設定で、「新しいタブ」から ⌘T を外す',
  'onboarding.shortcut.step2':
    '拡張機能のショートカット設定で、「Arcline のコマンドバーを開く」に ⌘T を割り当てる（範囲は「Brave 内」）',
  'onboarding.shortcut.open1': 'Brave のショートカット',
  'onboarding.shortcut.open2': '拡張機能のショートカット',
  'onboarding.shortcut.bound': '⌘T でコマンドバーが開くようになりました',
  'onboarding.shortcut.pending': 'まだ ⌘T は Arcline に割り当てられていません。',
  'onboarding.shortcut.undo':
    '元に戻すときは、Brave のショートカット設定で「新しいタブ」に ⌘T を登録し直します。',
  'onboarding.command.title': '{keys} でコマンドバーを開く',
  'onboarding.command.subtitle': 'タブ・履歴・Web をまとめて検索できます。',
  'onboarding.command.placeholder': '「gh」と入力して Tab を押してみてください',
  'onboarding.command.try': 'コマンドバーを開く',
  'onboarding.command.flicker': '⌘T でちらつかずに開く設定',

  // Tab Switcher
  'onboarding.switcher.title': '{keys} でタブを切り替える',
  'onboarding.switcher.titleUnbound': 'キーボードでタブを切り替える',
  'onboarding.switcher.subtitle':
    '{mod} を押したまま {key} を押すと、最近使った順にタブが並びます。{mod} を離すと、選んだタブへ移ります。',
  'onboarding.switcher.try1': 'この画面で {mod} を押したまま {key} を押し、一覧を出す',
  'onboarding.switcher.try2': '{mod} を離して別のタブへ移り、{keys} を軽く押してここへ戻る',
  'onboarding.switcher.practiceTab': '練習用のタブを開く',
  'onboarding.switcher.tried': 'できました。軽く押すと、いつでも直前のタブに戻れます。',
  'onboarding.switcher.more':
    '一覧では {key} で次へ進み、{close} でタブを閉じます。キーとページ画像のオン/オフは、設定で変えられます。',
  'onboarding.switcher.moreSpaces':
    '一覧では {key} で次へ進み、{close} でタブを閉じます。下の行は Space ごとのタブです。キーとページ画像のオン/オフは、設定で変えられます。',
  'onboarding.switcher.unbound':
    'タブスイッチャーにキーが割り当てられていません。拡張機能のショートカットで「Arcline のタブスイッチャーを開く」にキーを割り当ててください。ページ画像は設定でオフにできます。',
  'onboarding.switcher.noReaction':
    '反応しないときは、他のアプリが {keys} を使っているかもしれません。拡張機能のショートカットで別のキーにできます。',
  'onboarding.switcher.openShortcuts': '拡張機能のショートカット',

  // Brave tidy-up (Brave only)
  'onboarding.brave.title': 'Brave の画面を整える',
  'onboarding.brave.subtitle': 'この 6 つを設定すると、Brave のタブバーをしまえます。',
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
  'onboarding.done.switcherLabel': 'タブを切り替える',
  'onboarding.done.ai.title': 'CLI と Agent Skill',
  'onboarding.done.ai.body':
    'CLI と Agent Skill を使うと、Space、ピン、履歴を読み、ピンを追加できます。',
  'onboarding.done.raycast.title': 'Raycast 拡張',
  'onboarding.done.raycast.body': 'どのアプリからでも、Arcline の検索や新規タブを開けます。',
  'onboarding.done.guide.title': '使い方',
  'onboarding.done.guide.body':
    'できることの一覧です。このスタートガイドも、設定やコマンドバーからもう一度開けます。',
};
