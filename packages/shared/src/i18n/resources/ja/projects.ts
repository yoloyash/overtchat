import type { Translation } from "../../catalog";

export const projects: Translation["projects"] = {
  settingsLabel: "プロジェクト設定",
  nameInputLabel: "プロジェクト名",
  renameTitle: "プロジェクト名を変更",
  actionsLabel: "プロジェクト操作",
  deleteProject: "プロジェクトを削除",
  actions: {
    newChatIn: "{{name}}で新しいチャットを作成",
    removeFromProject: "プロジェクトから外す",
  },
  deleteDialog: {
    title: "プロジェクトを削除しますか？",
    description:
      "<name>{{name}}</name> が削除されます。中のチャットはメインの一覧に移動します。",
  },
  toast: {
    renameError: "プロジェクト名の変更に失敗しました",
    deletedTitle: "プロジェクトを削除しました",
    deletedDescription: "プロジェクト内のチャットをメインの一覧に移動しました。",
  },
  errors: {
    renameFallback: "プロジェクト名は変更されませんでした。",
    deleteFallback: "プロジェクトを削除できませんでした。",
  },
  chats: {
    heading: "チャット",
    filterPlaceholder: "チャットを絞り込み",
    empty: {
      title: "まだチャットはありません",
      description:
        "上から会話を始めましょう。このプロジェクト内のチャットは、このプロジェクトの指示とデフォルトモデルを共有します。",
      noMatches: "<query>{{query}}</query> に一致するチャットはありません。",
    },
    renameInputLabel: "チャットタイトル",
    pinned: "ピン留め",
    responding: "応答中…",
    actionsLabel: "{{title}}の操作",
    deleteDialog: {
      title: "チャットを削除しますか？",
      description: "<title>{{title}}</title> を完全に削除します。",
    },
    toast: {
      deleted: "チャットを削除しました",
      renameError: "チャット名の変更に失敗しました",
      removedTitle: "プロジェクトから外しました",
      removedDescription: "チャットをメインの一覧に移動しました。",
      moveError: "チャットの移動に失敗しました",
    },
    errors: {
      deleteFailed: "削除できませんでした",
      renameFallback: "チャットタイトルは変更されませんでした。",
      moveFallback: "チャットは元の場所のままです。",
    },
  },
  files: {
    sectionLabel: "プロジェクトファイル",
    title: "ファイル",
    description: "このプロジェクト内のすべてのチャットでモデルが参照できる資料です。",
    addFiles: "ファイルを追加",
    inputLabel: "追加するプロジェクトファイル",
    loadError: "プロジェクトファイルを読み込めませんでした。",
    pages_other: "{{count}}ページ",
    fromChat: "<chatLink>{{chat}}</chatLink> から",
    fromUnnamedChat: "<chatLink>チャット</chatLink> から",
    removeFileLabel: "{{filename}}をプロジェクトから削除",
    footer:
      "{{max}}件中{{used}}件のファイルを使用中。質問に必要なときに、モデルがファイルツールを使って読み取り・検索します。",
    toast: {
      limitTitle_other: "プロジェクトには最大{{count}}件のファイルを保存できます",
      limitPartial_other: "選択したファイルのうち、最初の{{count}}件のみ追加されました。",
      limitFull: "別のファイルを追加するには、既存のファイルを削除してください。",
      addError: "{{filename}}を追加できませんでした",
      removeError: "{{filename}}を削除できませんでした",
    },
    errors: {
      addFallback: "ファイルは追加されませんでした。",
      removeFallback: "ファイルはプロジェクトに残ったままです。",
    },
    fallbackFile: "ファイル",
  },
  instructions: {
    title: "指示",
    description: "このプロジェクト内のすべてのチャットに適用されます。",
    edit: "指示を編集",
    add: "指示を追加",
    dialogTitle: "プロジェクトの指示",
    dialogDescription:
      "{{name}}でのモデルの応答方法を指定します。前提知識やトーン、常に従ってほしい方針などを記入してください。",
    placeholder:
      "例: 常に簡潔な箇条書きで回答してください。読者はシニアエンジニアを想定してください。",
    unsavedChanges: "未保存の変更があります",
    toast: {
      saved: "指示を保存しました",
      saveError: "指示の保存に失敗しました",
    },
    errors: {
      saveFallback: "プロジェクトの指示は変更されませんでした。",
    },
  },
  model: {
    title: "デフォルトモデル",
    description: "このプロジェクトの新しいチャットでは、最初にこのモデルが使用されます。",
    accountDefault: "アカウントのデフォルト",
    noModels: "モデルが設定されていません",
    unavailable: "選択中のモデルは利用できないため、新しいチャットではアカウントのデフォルトが使用されます。",
    toast: {
      changeError: "デフォルトモデルの変更に失敗しました",
    },
    errors: {
      changeFallback: "もう一度お試しください。",
    },
  },
  saveToProject: {
    inProject: "プロジェクトに保存済み",
    saveToProject: "プロジェクトに保存",
    inProjectTitle: "{{project}}に保存済みです。再度保存すると、置き換えるか両方残すか選べます。",
    saveToProjectTitle: "{{project}}に保存",
    conflictDialog: {
      title: "{{filename}}を置き換えますか？",
      description:
        "<project>{{project}}</project> には同じ名前のファイルがすでにあります。置き換えても過去のチャットはそのまま維持され、両方残す場合は新しいファイルに連番付きの名前が付きます。",
      keepBoth: "両方残す",
      replace: "置き換える",
    },
    toast: {
      alreadyInProject: "すでに{{project}}に保存されています",
      savedToProject: "{{project}}に保存しました",
      openProject: "プロジェクトを開く",
      saveError: "{{filename}}を保存できませんでした",
    },
    errors: {
      uploadFailed: "アップロードに失敗しました（{{status}}）",
      saveFallback: "ファイルはプロジェクトに追加されませんでした。",
    },
  },
  mobile: {
    renamedToast: "名前を変更しました",
    renameError: "プロジェクト名を変更できませんでした",
    changeModelError: "デフォルトモデルを変更できませんでした",
    deleteError: "プロジェクトを削除できませんでした",
    notFound: "プロジェクトが見つかりません",
    renameProjectLabel: "{{name}}の名前を変更",
    chatCount_other: "{{count}}件のチャット",
    settingsHeading: "設定",
    instructionsPlaceholderDetail: "モデルに常に従ってほしい前提条件を追加",
    accountDefaultWithModel: "アカウントのデフォルト · {{model}}",
    chatsHeading: "チャット",
    chatsHeadingCount: "チャット · {{count}}",
    emptyChatsDescription:
      "このプロジェクト内のチャットは、このプロジェクトの指示・ファイル・デフォルトモデルを共有します。",
    deleteDialogMessage: "{{name}} が削除されます。中のチャットはメインの一覧に移動します。",
    instructions: {
      saveError: "指示を保存できませんでした",
      sheetSubtitle:
        "{{name}}内のすべてのチャットに適用されます。前提知識やトーン、常に従ってほしい方針などを記入してください。",
      saveLabel: "指示を保存",
    },
    files: {
      heading: "ファイル",
      headingCount: "ファイル · {{count}} / {{max}}",
      imageNotAllowedTitle: "{{name}}は画像です",
      imageNotAllowedMessage: "プロジェクトファイルに追加できるのはドキュメントやテキストファイルです。",
      addError: "{{filename}}を追加できませんでした",
      removeError: "{{filename}}を削除できませんでした",
      retryLoadLabel: "プロジェクトファイルの読み込みを再試行",
      loadErrorTap: "ファイルを読み込めませんでした。タップして再試行してください。",
      metaFromChat: " · <chatLink>{{chat}}</chatLink> から",
      metaFromUnnamedChat: " · <chatLink>チャット</chatLink> から",
      uploadingLabel: "{{name}}をアップロード中",
      addFilesHint: "このプロジェクト内のすべてのチャットでモデルが参照できる資料です",
      addFilesExistingDetail: "質問に必要なときに、モデルがこれらを読み取り・検索します。",
      removeConfirmTitle: "プロジェクトから削除しますか？",
      removeConfirmMessage:
        "{{filename}}は、このプロジェクト内のチャットから参照できなくなります。添付済みのメッセージ内のコピーは保持されます。",
    },
  },
};
