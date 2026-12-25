export const guideEn = {
  'guide.header': 'Guide',
  'guide.title': 'How to use Arcline',
  'guide.subtitle': 'Everyday actions, and the rest.',
  'guide.toc': 'Contents',
  'guide.unassigned': 'Not set',

  'guide.basics.title': 'The basics',
  'guide.basics.edge.key': 'Left edge',
  'guide.basics.edge.title': 'Show the sidebar',
  'guide.basics.edge.body':
    'Move your cursor to the left edge of the screen. It hides when you move away—try it on this page.',
  'guide.basics.command.title': 'Open the Command Bar',
  'guide.basics.command.body': 'Search tabs, favorites, pins, history and the web in one place.',
  'guide.basics.toggle.title': 'Keep the sidebar open',
  'guide.basics.toggle.body':
    'Keeps the sidebar beside the page, which moves over to make room; press again to hide it. The [dock] button at the bottom left of the sidebar does the same.',

  'guide.spaces.title': 'Spaces',
  'guide.spaces.lead': 'Separate places for your tabs—work, hobbies, the rest.',
  'guide.spaces.create.label': 'Create',
  'guide.spaces.create.body': 'Click [plus] at the bottom right of the sidebar.',
  'guide.spaces.switch.label': 'Switch',
  'guide.spaces.switch.body':
    'Click the dots at the bottom of the sidebar, or swipe left/right with two fingers on the sidebar.',
  'guide.spaces.tabs.label': 'Jump to a tab',
  'guide.spaces.tabs.body':
    'Hold the shortcut on the right (Control+Q unless you changed it): the first row lists the tabs you used last, each row below one Space (up to nine in a row). Press it again to move on: past the end of a row it goes into the next Space. The arrow keys move around the same row and change rows; let go to switch. A quick tap goes back to the last tab. On a Mac, Q/A also move on and back like the shortcut, F/B go around the row, and N/P go straight to the card above or below. ⌫ or Delete closes the selected tab. Keys can be changed in Settings → Shortcuts.',
  'guide.spaces.theme.label': 'Colors',
  'guide.spaces.theme.body':
    'Use [palette] next to the Space name to edit its theme color and gradient.',

  'guide.pins.title': 'Pins, folders and favorites',
  'guide.pins.lead': 'Saved in bookmarks (Other bookmarks / Arcline), so they survive restarts.',
  'guide.pins.pin.label': 'Pin',
  'guide.pins.pin.body':
    'Drag a tab into the pinned area, or click “Pin current tab”. Pins belong to the current Space.',
  'guide.pins.folder.label': 'Folders',
  'guide.pins.folder.body': 'Create one with [folderPlus] in the pinned area to group pins.',
  'guide.pins.favorite.label': 'Favorites',
  'guide.pins.favorite.body':
    'The icons at the top of the sidebar, shared by every Space. Drag a tab there, or right-click a tab and choose “Add to Favorites”.',

  'guide.temp.title': 'Temporary tabs and the archive',
  'guide.temp.lead': 'Tabs you haven’t pinned are temporary and sit below the divider.',
  'guide.temp.clear.label': 'Tidy up',
  'guide.temp.clear.body': '[clear] closes all temporary tabs at once.',
  'guide.temp.auto.label': 'Auto-archive',
  'guide.temp.auto.body':
    'Temporary tabs you haven’t used for a while are closed and moved to the archive (24 hours by default; change it in [settings]).',
  'guide.temp.restore.label': 'Bring back',
  'guide.temp.restore.body': 'Reopen closed tabs from [archive] at the bottom left of the sidebar.',

  'guide.command.title': 'Command Bar',
  'guide.command.lead':
    'Opens with {keys}. As you type, it suggests open tabs, favorites, pins, history and archived tabs.',
  'guide.command.site.label': 'Site search',
  'guide.command.site.body':
    'Type a short name and press Tab to search inside that site—“gh”, Tab, “react”. Add your own in [settings].',
  'guide.command.web.label': 'Web search',
  'guide.command.web.body': '⌘↵ / Ctrl+↵ searches the web for exactly what you typed.',
  'guide.command.move.label': 'Move',
  'guide.command.move.body': 'Pick a suggestion with ↑↓ or ⌃P / ⌃N.',

  'guide.flicker.title': 'Open the Command Bar without the flash',
  'guide.flicker.lead':
    'By default, ⌘T briefly opens a new tab before the Command Bar appears. Bind ⌘T straight to Arcline and it opens instantly over the current page.',
  'guide.flicker.step1': 'In Brave’s shortcut settings, remove ⌘T from “New tab”.',
  'guide.flicker.step2':
    'In extension shortcuts, set ⌘T for Arcline’s “Open the Arcline Command Bar” (scope: In Brave).',
  'guide.flicker.openBrave': 'Open Brave shortcuts',
  'guide.flicker.openExt': 'Open extension shortcuts',
  'guide.flicker.undo': 'To undo, add ⌘T back to “New tab” in Brave’s shortcut settings.',
  'guide.flicker.chrome':
    'In Chrome, assign any key you like to “Open the Arcline Command Bar” in extension shortcuts; it opens the Command Bar without the flash.',
  'guide.tools.title': 'Companion tools',
  'guide.tools.lead': 'Use Arcline from outside the browser.',
  'guide.tools.ai.title': 'CLI and Agent Skill',
  'guide.tools.ai.body':
    'AI agents such as Claude Code or Codex can look through your Spaces, pins and history, and add pins for you.',
  'guide.tools.ai.how':
    'Copy the setup instructions and paste them into your AI agent—it installs the CLI and the Skill.',
  'guide.tools.copy': 'Copy setup instructions',
  'guide.tools.copied': 'Copied',
  'guide.tools.raycast.title': 'Raycast extension',
  'guide.tools.raycast.body':
    'Search Arcline and open new tabs from Raycast, whatever app you are in.',
  'guide.tools.raycast.how':
    'Copy these separate instructions for your AI agent; it installs the extension and walks you through adding it to Raycast.',
  'guide.tools.more': 'Details on GitHub',

  'guide.help.title': 'Troubleshooting',
  'guide.help.noSidebar.q': 'The sidebar doesn’t appear',
  'guide.help.noSidebar.a': 'Tabs opened before installing Arcline need to be reloaded once.',
  'guide.help.internal.q': 'Browser settings pages',
  'guide.help.internal.a':
    'Pages like brave:// or chrome:// can’t show the hover sidebar; Arcline opens in the browser’s side panel there instead.',
  'guide.help.startGuide': 'Open the Start Guide again',
  'guide.help.feedback': 'Send feedback',
} as const;

export const guideJa: Record<keyof typeof guideEn, string> = {
  'guide.header': '使い方',
  'guide.title': 'Arcline の使い方',
  'guide.subtitle': 'よく使う操作と、できることのまとめです。',
  'guide.toc': '目次',
  'guide.unassigned': '未設定',

  'guide.basics.title': '基本の操作',
  'guide.basics.edge.key': '左端',
  'guide.basics.edge.title': 'サイドバーを出す',
  'guide.basics.edge.body':
    '画面の左端にカーソルを寄せると現れ、離れると隠れます。このページでも試せます。',
  'guide.basics.command.title': 'コマンドバーを開く',
  'guide.basics.command.body': 'タブ・お気に入り・ピン・履歴・Web をまとめて検索できます。',
  'guide.basics.toggle.title': 'サイドバーを固定する',
  'guide.basics.toggle.body':
    'サイドバーをページの横に出したままにします。ページはその分だけ右に寄ります。もう一度押すと隠れます。サイドバー左下の [dock] でも切り替えられます。',

  'guide.spaces.title': 'Space',
  'guide.spaces.lead': '仕事用、趣味用、という置き場です。',
  'guide.spaces.create.label': '作る',
  'guide.spaces.create.body': 'サイドバー右下の [plus] を押します。',
  'guide.spaces.switch.label': '切り替える',
  'guide.spaces.switch.body':
    'サイドバー下部の点を押すか、サイドバーの上で 2 本指で左右にスワイプします。',
  'guide.spaces.tabs.label': 'タブへ飛ぶ',
  'guide.spaces.tabs.body':
    '右のショートカット（変えていなければ Control+Q）を押し続けると、1行目に最近使ったタブが、その下に Space ごとの行が並びます（1行に9個まで）。もう一度押すと次へ進み、行の端まで来ると次の Space の行へ移ります。矢印キーの左右は同じ行の中を巡り、上下で行を移ります。離すとそのタブへ移動します。一瞬押すだけなら直前のタブへ戻ります。Mac では Q/A がショートカットと同じく進む・戻る、F/B が同じ行の巡回、N/P が真上・真下のカードへの移動です。⌫ か Delete で選んでいるタブを閉じます。キーは設定の「ショートカット」で変えられます。',
  'guide.spaces.theme.label': '色を変える',
  'guide.spaces.theme.body':
    'Space 名の横の [palette] から、テーマカラーやグラデーションを編集できます。',

  'guide.pins.title': 'ピン・フォルダ・お気に入り',
  'guide.pins.lead':
    'よく使うページを残しておく場所です。ブラウザのブックマーク（その他のブックマーク / Arcline）に保存されるので、再起動しても残ります。',
  'guide.pins.pin.label': 'ピン留め',
  'guide.pins.pin.body':
    'タブをピンの欄へドラッグするか、「現在のタブをピン留め」を押します。ピンはその Space だけに表示されます。',
  'guide.pins.folder.label': 'フォルダ',
  'guide.pins.folder.body': 'ピンの欄の [folderPlus] から作り、ピンをまとめられます。',
  'guide.pins.favorite.label': 'お気に入り',
  'guide.pins.favorite.body':
    'サイドバー上部に並び、すべての Space で共通です。タブをそこへドラッグするか、タブを右クリックして「お気に入りに追加」を選びます。',

  'guide.temp.title': '一時タブとアーカイブ',
  'guide.temp.lead': 'ピン留めしていないタブは一時タブとして、区切り線の下に並びます。',
  'guide.temp.clear.label': '片付ける',
  'guide.temp.clear.body': '[clear] で一時タブをまとめて閉じます。',
  'guide.temp.auto.label': '自動アーカイブ',
  'guide.temp.auto.body':
    'しばらく使っていない一時タブは自動で閉じ、アーカイブに移ります（標準は 24 時間。[settings] の設定で変更できます）。',
  'guide.temp.restore.label': '元に戻す',
  'guide.temp.restore.body': 'サイドバー左下の [archive] から、閉じたタブを開き直せます。',

  'guide.command.title': 'コマンドバー',
  'guide.command.lead':
    '{keys} で開きます。入力すると、開いているタブ・お気に入り・ピン・履歴・アーカイブから候補が出ます。',
  'guide.command.site.label': 'サイト内検索',
  'guide.command.site.body':
    '略称を入力して Tab を押すと、そのサイトの中を検索します（「gh」→ Tab →「react」）。[settings] の設定で自分用のものも追加できます。',
  'guide.command.web.label': 'そのまま Web 検索',
  'guide.command.web.body': '⌘↵ / Ctrl+↵ で、入力した言葉をそのまま Web 検索します。',
  'guide.command.move.label': '候補を選ぶ',
  'guide.command.move.body': '↑↓ か ⌃P / ⌃N で選びます。',

  'guide.flicker.title': 'コマンドバーをちらつかずに開く',
  'guide.flicker.lead':
    '標準の ⌘T は、一瞬新しいタブを開いてからコマンドバーを出します。⌘T を Arcline に直接割り当てると、今のページの上にすぐ開きます。',
  'guide.flicker.step1': 'Brave のショートカット設定で、「新しいタブ」から ⌘T を外します。',
  'guide.flicker.step2':
    '拡張機能のショートカット設定で、Arcline の「Arcline のコマンドバーを開く」に ⌘T を割り当てます（範囲は「Brave 内」）。',
  'guide.flicker.openBrave': 'Brave のショートカット設定を開く',
  'guide.flicker.openExt': '拡張機能のショートカット設定を開く',
  'guide.flicker.undo':
    '元に戻すときは、Brave のショートカット設定で「新しいタブ」に ⌘T を登録し直します。',
  'guide.flicker.chrome':
    'Chrome では、拡張機能のショートカット設定で「Arcline のコマンドバーを開く」に好きなキーを割り当てると、ちらつかずに開けます。',
  'guide.tools.title': '連携ツール',
  'guide.tools.lead': 'ブラウザの外から Arcline を使うためのツールです。',
  'guide.tools.ai.title': 'CLI と Agent Skill',
  'guide.tools.ai.body':
    'Claude Code や Codex などの AI エージェントが、Space・ピン・履歴を調べたり、ピンを追加したりできます。',
  'guide.tools.ai.how':
    'セットアップ用の指示をコピーして AI エージェントに貼り付けると、CLI と Skill を入れます。',
  'guide.tools.copy': 'セットアップ用の指示をコピー',
  'guide.tools.copied': 'コピーしました',
  'guide.tools.raycast.title': 'Raycast 拡張',
  'guide.tools.raycast.body':
    'どのアプリを使っていても、Raycast から Arcline の検索や新規タブを開けます。',
  'guide.tools.raycast.how':
    'こちらは別の指示です。AI エージェントに貼り付けると、拡張の準備をして、Raycast への取り込み方を案内してくれます。',
  'guide.tools.more': 'GitHub で詳しく見る',

  'guide.help.title': '困ったとき',
  'guide.help.noSidebar.q': 'サイドバーが出ない',
  'guide.help.noSidebar.a':
    'インストール前から開いていたタブでは、ページを一度再読み込みしてください。',
  'guide.help.internal.q': 'ブラウザの設定画面など',
  'guide.help.internal.a':
    'brave:// や chrome:// のページでは左端のサイドバーを出せないため、代わりにブラウザのサイドパネルに表示されます。',
  'guide.help.startGuide': 'スタートガイドをもう一度見る',
  'guide.help.feedback': 'フィードバックを送る',
};
