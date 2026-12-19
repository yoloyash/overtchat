import type { Translation } from "../../catalog";

export const services: Translation["services"] = {
  page: {
    title: "サービス",
    description:
      "このサーバーの検索および音声プロバイダーを管理します。ローカルサービスは overtchat setup でインストールされます。",
    loading: "サービスを読み込み中…",
    loadError: "サーバーサービスを読み込めませんでした。",
  },
  capabilities: {
    search: {
      title: "ウェブ検索",
      description: "OvertChatが最初に試行するプロバイダーを選択します。",
      providerLabel: "ウェブ検索プロバイダー",
      updatedTitle: "ウェブ検索を更新しました",
      updateErrorTitle: "ウェブ検索を更新できませんでした",
      providers: {
        bundled: "内蔵SearXNG",
        brave: "Brave Search API",
        keenable: "Keenable Search API",
        searxng: "既存のSearXNG",
        disabled: "無効",
      },
    },
    tts: {
      title: "テキスト読み上げ",
      description: "このサーバーの全員が使用するプロバイダーを選択します。",
      providerLabel: "テキスト読み上げプロバイダー",
      updatedTitle: "テキスト読み上げを更新しました",
      updateErrorTitle: "テキスト読み上げを更新できませんでした",
      providers: {
        bundled: "内蔵Kokoro",
        "openai-compatible": "OpenAI互換API",
        disabled: "無効",
      },
    },
    stt: {
      title: "音声テキスト変換",
      description: "このサーバーの全員が使用するプロバイダーを選択します。",
      providerLabel: "音声テキスト変換プロバイダー",
      updatedTitle: "音声テキスト変換を更新しました",
      updateErrorTitle: "音声テキスト変換を更新できませんでした",
      providers: {
        bundled: "内蔵Parakeet",
        "openai-compatible": "OpenAI互換API",
        disabled: "無効",
      },
    },
  },
  fields: {
    providerTitle: "プロバイダー",
    bundledMissingDescription: "{{provider}}はこのサーバーにインストールされていません。実行コマンド: overtchat setup",
    providerOptionNotInstalled: "{{provider}} — 未インストール",
    apiBaseUrlTitle: "APIベースURL",
    apiKeyTitle: "APIキー",
    apiKeyConfiguredDescription: "キーが設定されています。維持する場合は空欄のままにしてください。",
    keenableKeyConfiguredDescription:
      "キーが設定されています。維持する場合は空欄のままにしてください。デフォルトのデータポリシーでは、キーの有無にかかわらずKeenableはクエリ・結果・サーバーIP・ユーザーエージェントをログに記録し、固定の保持期間は設けていません。",
    keenableKeyOptionalDescription:
      "任意です。keen_ キーがない場合、OvertChatはレート制限付きのキーレスエンドポイントを使用します。デフォルトのデータポリシーでは、キーの有無にかかわらずKeenableはクエリ・結果・サーバーIP・ユーザーエージェントをログに記録し、固定の保持期間は設けていません。",
    searchOrderTitle: "検索順序",
    searchOrderDescription:
      "優先プロバイダーが失敗した場合、OvertChatは無料の検索プロバイダーを試行します。",
    modelTitle: "モデル",
    defaultVoiceTitle: "デフォルト音声",
  },
  actions: {
    testing: "テスト中…",
    testConnection: "接続をテスト",
  },
  errors: {
    updateUnchanged: "プロバイダーは変更されませんでした。",
    connectFailed: "プロバイダーに接続できませんでした。",
    loadCapabilitiesFailed: "サーバー機能情報を読み込めませんでした。",
    serviceRequestFailed: "サービスリクエストを完了できませんでした。",
  },
  voice: {
    title: "リアルタイム音声",
    description:
      "上記の音声プロバイダーと選択したチャットモデルを使った、割り込み可能なライブ会話です。",
    statusTitle: "ステータス",
    configuredLabel: "設定済み",
    configuredDescription: "このサーバーでリアルタイム音声会話が利用できます。",
    notInstalledLabel: "未インストール",
    notInstalledDescription: "overtchat setup を実行してリアルタイム音声会話を有効にしてください。",
    needsSttLabel: "音声テキスト変換が必要",
    needsSttDescription: "上で音声テキスト変換プロバイダーを選択してください。",
    needsTtsLabel: "テキスト読み上げが必要",
    needsTtsDescription: "上でテキスト読み上げプロバイダーを選択してください。",
    incompleteSetupLabel: "設定が不完全です",
    incompleteSetupDescription: "overtchat setup を実行してリアルタイム音声の設定を修復してください。",
  },
  mobile: {
    list: {
      sectionTitle: "サーバーサービス",
      sectionDescription: "これらのプロバイダーはこのサーバーの全員が使用します。",
    },
    status: {
      needsSetup: "要設定",
      unavailable: "利用不可",
      disabled: "無効",
    },
    voice: {
      rowTitle: "音声会話",
      readyDetail: "ライブ音声会話の準備ができています。",
      unavailableDetail:
        "リアルタイム音声のインストールと音声プロバイダーの設定が必要です。ホスト上で overtchat setup を実行してインストールまたは修復してください。",
    },
    detail: {
      fallbackTitle: "サービス",
      notFound: "サービスが見つかりません。",
      providerDescription: "変更はこのサーバー上の全員に影響します。",
      notInstalledDetail: "このサービスをインストールするには、サーバーで overtchat setup を実行してください。",
      apiKeySavedHint: "キーは保存されています。維持する場合は空欄のままにしてください。",
      apiKeyEmptyHint: "プロバイダーのキーを入力してください。",
      searchFallbackNote:
        "優先検索プロバイダーが失敗した場合、OvertChatは無料の検索プロバイダーを試行します。",
      save: "サービスを保存",
      saved: "サービスを保存しました",
    },
  },
};
