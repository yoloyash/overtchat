import type { Translation } from "../../catalog";

export const data: Translation["data"] = {
  title: "データ",
  description: "他のプラットフォームからチャットをインポートしたり、ご自身のデータをエクスポートしたりできます。",
  import: {
    title: "インポート",
    description:
      "ChatGPT、Claude.ai、OpenWebUI、OvertChatのエクスポートに対応しています。",
    fileTitle: "インポートファイル",
    fileDescription:
      "ダウンロードしたJSONまたはZIPファイルを選択してください。表示されるチャット本文と思考プロセスは保持されますが、添付ファイル・画像・分岐はインポートされません。",
    importing: "インポート中…",
    chooseFile: "ファイルを選択",
    failedWithStatus: "インポートに失敗しました（{{status}}）",
    failed: "インポートに失敗しました。",
    completeTitle: "インポート完了",
    completeChats_other: "{{format}}から{{count}}件のチャットをインポートしました。",
    completeWithMemories: "{{format}}から{{chats}}と{{memories}}をインポートしました。",
    chatCount_other: "チャット{{count}}件",
    memoryCount_other: "メモリ{{count}}件",
  },
  export: {
    title: "エクスポート",
    description: "すべてのチャットを1つのOvertChat JSONファイルとしてダウンロードします。",
    fileTitle: "エクスポートファイル",
    fileDescription: "バックアップや、データを損なわない再インポートに使用できます。",
    download: "エクスポートをダウンロード",
  },
  sharedChats: {
    title: "共有チャット",
    description: "会話の公開リンクを管理します。",
    loading: "共有チャットを読み込み中…",
    updated: "更新日 {{date}}",
    unshare: "共有を解除",
    empty: "共有中のチャットはありません。",
  },
  mobile: {
    export: {
      description:
        "バックアップや再インポート用に、チャットをOvertChat JSONファイルとして保存します。",
      action: "チャットをエクスポート",
      failedWithStatus: "チャットをエクスポートできませんでした（{{status}}）。",
      saved: "選択したフォルダーにエクスポートを保存しました。",
    },
    import: {
      description:
        "ChatGPT、Claude.ai、OpenWebUI、OvertChatのJSONまたはZIPエクスポート（最大50 MB）に対応しています。表示本文と思考プロセスは保持されますが、添付ファイル・画像・分岐はインポートされません。",
      chooseFile: "インポートファイルを選択",
      tooLarge: "インポートファイルは50 MB以下にしてください。",
      confirmTitle: "チャットをインポートしますか？",
      confirmMessage:
        "{{name}}をアカウントにインポートしますか？同じファイルを再度インポートすると重複が作成される場合があります。",
      complete: "{{chats}}、{{messages}}、{{memories}}をインポートしました。",
      messageCount_other: "メッセージ{{count}}件",
    },
  },
};
