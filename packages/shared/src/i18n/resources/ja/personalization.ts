import type { Translation } from "../../catalog";

export const personalization: Translation["personalization"] = {
  title: "パーソナライズ",
  description: "あなた自身の情報をOvertChatに伝え、チャット間で記憶する内容を管理します。",
  loading: "パーソナライズを読み込み中…",
  loadError: "パーソナライズを読み込めませんでした。",
  profile: {
    title: "あなたについて",
    description:
      "これらの項目はここでのみ変更できます。空欄の項目はモデルのコンテキストに追加されません。",
    enabled: {
      title: "パーソナライズを使用",
      description:
        "プロフィールと保存済みメモリをチャットに含め、依頼されたときにモデルがメモリを管理できるようにします。一時的なチャットではパーソナライズは一切使用されません。",
    },
    preferredName: {
      title: "呼び名",
      description: "OvertChatに何と呼んでほしいですか？",
    },
    occupation: {
      title: "職業",
    },
    about: {
      title: "その他の情報",
      description: "興味・価値観・考慮してほしい好みなど。",
    },
    optionalPlaceholder: "任意",
    savedToast: "パーソナライズを保存しました",
    saveError: "パーソナライズの保存に失敗しました。",
  },
  memories: {
    title: "保存済みメモリ",
    description:
      "何かを記憶・忘却するよう明示的に依頼すると、モデルがこれらの項目を追加・更新・削除できます。プロフィールとメモリで合計4 KiBのコンテキスト枠を共有します。",
    usageTooltip:
      "コンテキスト {{limit}}バイト中{{bytes}}バイト（プロフィールを含む） · メモリ {{entryLimit}}件中{{entries}}件",
    usageBadge: "{{percent}}%使用",
    clearedToast: "メモリをすべて消去しました",
    add: "メモリを追加",
    searchPlaceholder: "メモリを検索",
    emptyTitle: "まだ何も記憶されていません",
    emptyDescription: "OvertChatに覚えておくよう依頼するか、手動で追加してください。",
    noMatches: "<query>{{query}}</query> に一致するメモリはありません。",
    updated: "更新日 {{date}}",
    editAriaLabel: "{{key}}を編集",
    editTitle: "メモリを編集",
    dialog: {
      description: "パーソナライズがオンのとき、保存済みメモリは今後のチャットに含まれます。",
      valueLabel: "OvertChatに記憶してほしい内容",
      valueAriaLabel: "メモリの内容",
      valuePlaceholder: "簡潔な回答を好む。",
      keyLabel: "ラベル",
      keyAriaLabel: "メモリのキー",
      keyHint:
        "このメモリを後から更新するために使用します。英字で始め、小文字の英数字またはアンダースコアを使用してください。",
      updatedToast: "メモリを更新しました",
      addedToast: "メモリを追加しました",
      updateError: "メモリの更新に失敗しました。",
      addError: "メモリの追加に失敗しました。",
    },
    deleteDialog: {
      ariaLabel: "{{key}}を削除",
      buttonTitle: "メモリを削除",
      title: "このメモリを削除しますか？",
      description: "今後の会話にOvertChatがこの情報を含めなくなります。",
      deletedToast: "メモリを削除しました",
      error: "メモリの削除に失敗しました。",
    },
    clearDialog: {
      trigger: "すべて消去",
      title: "すべてのメモリを消去しますか？",
      description:
        "保存済みのメモリをすべて完全に削除します。プロフィールの項目は影響を受けません。",
      clearing: "消去中…",
      error: "メモリの消去に失敗しました。",
    },
    searchLabel: "メモリを検索",
  },
  mobile: {
    openOnWeb: "Web版で開く",
    profile: {
      description: "空欄の項目はモデルのコンテキストに追加されません。",
      enabledDescription:
        "プロフィールとメモリをチャットに含め、依頼されたときにモデルがメモリを管理できるようにします。一時的なチャットでは使用されません。",
      saveError: "パーソナライズを保存できませんでした。",
      saveLabel: "パーソナライズを保存",
    },
    memories: {
      description:
        "何かを記憶・忘却するよう明示的に依頼すると、モデルがこれらの項目を変更できます。プロフィールとメモリで合計4 KiBのコンテキスト枠を共有します。",
      deleteError: "メモリを削除できませんでした",
      clearError: "メモリを消去できませんでした",
      usageAccessibility:
        "{{percent}}%使用、コンテキスト{{limit}}バイト中{{bytes}}バイト、メモリ{{entryLimit}}件中{{entries}}件",
      usageDetail: "{{limit}}バイト中{{bytes}}バイト · メモリ{{entryLimit}}件中{{entries}}件",
      clearAllLabel: "すべてのメモリを消去",
      noMatches: "「{{query}}」に一致するメモリはありません。",
      saveError: "メモリを保存できませんでした。",
      keyHint: "英字で始め、小文字の英数字またはアンダースコアを使用してください。",
    },
  },
};
