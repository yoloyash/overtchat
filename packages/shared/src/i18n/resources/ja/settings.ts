import type { Translation } from "../../catalog";

export const settings: Translation["settings"] = {
  general: {
    title: "一般",
    description: "このブラウザーに保存される設定です。",
    messages: {
      title: "メッセージ",
      description: "会話に表示する詳細情報を選択します。",
      expandActivity: {
        title: "思考プロセスとツールを展開",
        description: "クリックせずに各応答の思考プロセスとツール手順を開いた状態にします。",
      },
      messageStats: {
        title: "メッセージ統計",
        description: "アシスタントのメッセージにトークン数と生成速度を表示します。",
        toggle: "メッセージ統計を表示",
      },
      contextMeter: {
        title: "コンテキストメーター",
        description: "チャットヘッダーにコンテキストウィンドウの使用量を表示します。",
        toggle: "コンテキストメーターを表示",
      },
      sessionCost: {
        title: "セッションコスト",
        description: "チャットヘッダーにセッションのコストを表示します。",
        toggle: "セッションコストを表示",
      },
      thinkingStyle: {
        title: "思考スタイル",
        description: "応答が思考中やツール使用中に、ステータス行をどう動かすかを選びます。",
        options: {
          plain: "シンプル",
          words: "言葉あそび",
          blob: "ブロブ",
          decode: "デコード",
        },
      },
    },
  },
  appearance: {
    title: "外観",
    description: "OvertChatの見た目と読みやすさを設定します。",
    display: {
      title: "表示",
      description: "この端末に保存されます。",
    },
    theme: {
      title: "テーマ",
      description: "テーマを固定するか、システム設定に合わせます。",
      light: "ライト",
      dark: "ダーク",
      system: "システム",
    },
    accent: {
      title: "アクセントカラー",
      description: "この端末でのインターフェースの色調を設定します。デフォルトはオリーブです。",
    },
    font: {
      title: "インターフェースフォント",
      description: "アプリ全体で使用するフォントを選択します。",
      system: "システム",
    },
    language: {
      title: "言語",
      description: "この端末でのインターフェース言語を選択します。",
      system: "システム",
    },
  },
  alerts: {
    title: "アラート",
    description:
      "バックグラウンドでチャットの応答が完了したときに通知します。この端末でのみ、OvertChatが開いている間だけ動作します。",
    descriptionWithAgents:
      "バックグラウンドでチャットの応答が完了したときや、エージェントが対応を必要としたとき・完了したとき・失敗したときに通知します。この端末でのみ、OvertChatが開いている間だけ動作します（閉じている間はスマートフォンに通知されます）。",
    sound: {
      title: "サウンドを鳴らす",
      description: "応答が完了したときに短いチャイムを鳴らします。",
      descriptionWithAgents:
        "短いチャイムを鳴らします。エージェントの対応が必要なときは上がる音、エージェントや応答が完了したときは下がる音が鳴ります。",
    },
    system: {
      title: "システム通知",
      description: "ウィンドウがバックグラウンドにあるときに表示されます。",
      descriptionWithAgents:
        "ウィンドウがバックグラウンドにあるときに表示されます。手前に表示されているときは、代わりに画面の隅にエージェントのアラートが表示されます。",
      unsupported: "システム通知を利用するには、HTTPS接続の対応ブラウザー、またはデスクトップアプリが必要です。",
      blocked:
        "ブラウザーまたはシステム設定でこのサイトの通知を許可してから、もう一度オンにしてください。",
    },
  },
  nav: {
    ariaLabel: "設定",
    pageSelectLabel: "設定ページ",
    groups: {
      preferences: "環境設定",
      account: "アカウント",
      administration: "管理",
    },
    items: {
      general: "一般",
      personalization: "パーソナライズ",
      tools: "ツール",
      profile: "プロフィール",
      security: "セキュリティ",
      data: "データ",
      models: "モデル",
      services: "サービス",
      agents: "エージェント",
      users: "ユーザー",
    },
  },
  pairs: {
    keyLabel: "{{label}}のキー {{index}}",
    valueLabel: "{{label}}の値 {{index}}",
  },
  mobile: {
    common: {
      openInBrowser: "ブラウザーで開く",
    },
    unsaved: {
      title: "変更を破棄しますか？",
      message: "変更はまだ保存されていません。",
      keepEditing: "編集を続ける",
      discard: "破棄する",
    },
    errors: {
      requestFailed: "リクエストを完了できませんでした。",
      openBrowserFailed: "ブラウザーを開けませんでした",
      adminRequired: "管理者権限が必要です。",
      settingUnavailable: "この設定は利用できません。サーバーのバージョンを確認してください。",
      serviceNotInstalled: "このサービスはインストールされていません。サーバーで overtchat setup を実行してください。",
    },
    index: {
      yourProfile: "プロフィール",
      chatAndTools: "チャットとツール",
      notifications: "通知",
      dataAndBackups: "データとバックアップ",
      adminDescription: "ここでの変更は、このサーバー上の全員に影響します。",
      agentConnections: "エージェント接続",
      appGroup: "アプリ",
      server: "サーバー",
      about: "このアプリについて",
      signOutFailed: "サインアウトできませんでした。",
    },
    about: {
      appVersion: "アプリバージョン",
      unknown: "不明",
      build: "ビルド",
      development: "開発版",
      serverVersion: "サーバーバージョン",
      rate: "OvertChatを評価",
    },
    server: {
      connectedServer: "接続中のサーバー",
      address: "アドレス",
      openInBrowser: "サーバーをブラウザーで開く",
      changeDescription: "サーバーを変更すると、この端末からサインアウトされます。",
      confirmTitle: "サーバーを変更しますか？",
      confirmMessage: "別のサーバーを選択する前に、この端末からサインアウトされます。",
      changeServer: "サーバーを変更",
    },
    chat: {
      messagesDescription: "この端末での表示設定です。",
      expandActivityDetail: "タップせずに各応答の思考プロセスとツール手順を開いた状態にします。",
      messageStatsDetail: "応答の下に日時・トークン数・生成速度を表示します。",
      contextMeterDetail: "チャットヘッダーにコンテキストウィンドウのリングを表示します。",
      sessionCostDetail: "料金情報がある場合、使用量の詳細に記録されたコストを表示します。",
      thinkingStyleDetail: "応答が思考中やツール使用中に、ステータス行をどう動かすかを選びます。",
    },
    notifications: {
      responsesTitle: "応答",
      responsesDescription: "このサーバー上のこの端末とアカウント向けの設定です。",
      chatResponsesTitle: "チャットの応答",
      chatResponsesDetail: "保存されたチャットの応答が完了したときに通知します。",
      agentActivityTitle: "エージェントのアクティビティ",
      agentActivityDetail: "エージェントが承認や回答を必要としたとき、完了したとき、または失敗したときに通知します。",
      signInRequestsTitle: "サインインリクエスト",
      signInRequestsDetail:
        "コードを入力する代わりに、このスマートフォンからアカウントへのサインインを承認します。",
      privacyTitle: "プライバシー",
      showPreviewsTitle: "プレビューを表示",
      showPreviewsDetail:
        "チャットのタイトルと本文、エージェントのセッション名、エージェントの質問や回答、サインイン元のブラウザーやアプリ名を含めます。プレビューはExpoおよびAppleまたはGoogleを経由し、ロック画面に表示される場合があります。",
      phoneSettingsTitle: "スマートフォンの通知設定",
      phoneSettingsDetail: "権限、サウンド、ロック画面での表示",
      securityTitle: "セキュリティ",
    },
    appearance: {
      searchFont: "インターフェースフォントを検索",
      searchLanguage: "言語を検索",
    },
  },
};
