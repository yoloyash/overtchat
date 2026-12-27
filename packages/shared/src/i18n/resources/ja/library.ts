import type { Translation } from "../../catalog";

export const library: Translation["library"] = {
  browser: {
    search: "ライブラリを検索",
    viewLabel: "ライブラリの表示",
    listView: "リスト表示",
    gridView: "グリッド表示",
    loading: "ライブラリを読み込み中…",
    loadError: "ライブラリを読み込めませんでした。",
    refreshError: "ライブラリを更新できませんでした。",
    emptySearchTitle: "一致するファイルがありません",
    emptyTitle: "ライブラリは空です",
    emptySearchDescription: "別のファイル名を試してください。",
    emptyDescription: "保存されたチャットに添付したファイルがここに表示され、再利用できます。",
    filesLabel: "ライブラリファイル",
    alreadyAttached: "添付済み",
    openFile: "{{filename}}を開く",
    loadMore: "さらに読み込む",
  },
  picker: {
    title: "ライブラリから追加",
    closeLabel: "ライブラリを閉じる",
    description: "保存されたチャットからファイルを選択してください。",
    selectedCount_other: "{{count}}件選択中",
    addFilesEmpty: "ファイルを追加",
    addFiles_other: "{{count}}件のファイルを追加",
  },
};
