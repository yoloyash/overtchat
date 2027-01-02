import type { Translation } from "../../catalog";

export const auth: Translation["auth"] = {
  fields: {
    name: "名前",
    email: "メールアドレス",
    password: "パスワード",
  },
  actions: {
    signOut: "サインアウト",
    signingOut: "サインアウト中…",
  },
  desktopServer: {
    connectedTo: "<host>{{host}}</host> に接続済み",
    changeServer: "サーバーを変更",
  },
  login: {
    title: "おかえりなさい",
    subtitle: "続行するにはサインインしてください。",
    submit: "サインイン",
    submitting: "サインイン中…",
    failed: "サインインに失敗しました",
    failedWithStatus: "サインインに失敗しました（{{status}}）",
    or: "または",
    ssoContinue: "{{provider}}で続行",
    ssoWaiting: "{{provider}}を待機中…",
    ssoInBrowser:
      "ブラウザーでサインインを完了してください。最初からやり直す場合は「{{provider}}で続行」を選択してください。",
    forgotPassword: "パスワードをお忘れですか？",
    recoveryAdmin:
      "パスワードをリセットするには、サーバー管理者に連絡してください。ご自身が管理者の場合は、他の管理者に依頼することもできます。",
    recoveryCli:
      "すべての管理者がロックアウトされた場合は、サーバー所有者がサーバー上で <resetPassword>{{resetPassword}}</resetPassword> を実行できます。認証アプリを紛失した場合は <resetTwoFactor>{{resetTwoFactor}}</resetTwoFactor> を実行してください。",
  },
  signup: {
    title: "最初のアカウントを作成",
    subtitle: "これが管理者アカウントになります。作成後、新規登録は閉じられます。",
    setupCode: "セットアップコード",
    setupCodeHint:
      "インストーラーに表示されたコードを使用するか、サーバーで overtchat status を実行、またはアプリコンテナーのログを確認してください。",
    passwordHint: "8文字以上。",
    submit: "アカウントを作成",
    failedWithStatus: "登録に失敗しました（{{status}}）",
  },
  sso: {
    errors: {
      signupDisabled:
        "お使いの{{provider}}アカウントには、このサーバーのOvertChatアカウントがありません。管理者に追加を依頼してください。",
      accountNotLinked:
        "お使いの{{provider}}アカウントをOvertChatアカウントと照合できませんでした。管理者に相談してください。",
      emailMissing:
        "{{provider}}からメールアドレスが共有されなかったため、ユーザーを特定できません。管理者に設定の確認を依頼してください。",
      banned: "このサーバーのアカウントは無効になっています。管理者に相談してください。",
      cancelled: "サインインがキャンセルされました。",
      expired: "サインインがタイムアウトしました。もう一度お試しください。",
      generic:
        "{{provider}}でサインインできませんでした。もう一度お試しいただき、解決しない場合は管理者に相談してください。",
    },
  },
  signInRequest: {
    title: "サインインしようとしているのはあなたですか？",
    instruction: "サインイン画面に表示されている番号を選択してください。",
    choicesLabel: "番号の選択肢",
    deny: "いいえ、違います",
    toast: {
      approvedTitle: "サインインを承認しました",
      mismatchTitle: "サインインをブロックしました",
      mismatchDescription:
        "番号が一致しませんでした。ご自身による操作であればもう一度お試しください。心当たりがない場合はパスワードを変更してください。",
      deniedTitle: "サインインを拒否しました",
      deniedDescription: "心当たりがない場合はパスワードを変更してください。",
      expiredTitle: "このリクエストは期限切れです",
      errorTitle: "サインインリクエストに応答できませんでした",
      errorDescription: "接続を確認してもう一度お試しください。",
    },
  },
  twoFactor: {
    methods: {
      useAuthenticator: "認証アプリを使用",
      useBackupCode: "バックアップコードを使用",
      approveOnAnotherDevice: "別の端末で承認",
    },
    code: {
      title: "二要素認証",
      totpDescription: "認証アプリに表示されている6桁のコードを入力してください。",
      backupDescription: "二要素認証の設定時に保存したバックアップコードを入力してください。",
      totpLabel: "認証コード",
      backupLabel: "バックアップコード",
      verify: "確認",
      verifying: "確認中…",
      lostHelp:
        "認証アプリとバックアップコードを紛失した場合は、サーバー管理者に二要素認証のリセットを依頼してください。",
    },
    approval: {
      title: "このサインインを承認",
      description:
        "サインイン済みのスマートフォンまたはコンピューターでOvertChatを開き、この番号を選択してください。",
      sendNewRequest: "新しいリクエストを送信",
      sendingLabel: "リクエストを送信中",
      numberLabel: "番号 {{number}}",
      sending: "リクエストを送信中…",
      verifying: "承認されました。サインイン中…",
      waiting: "承認を待機中…",
      networkError: "サーバーに接続できませんでした。接続を確認してもう一度お試しください。",
      ended: {
        denied: "別の端末でサインインが拒否されました。",
        mismatch: "異なる番号が選択されたため、サインインはブロックされました。",
        expired: "リクエストが期限切れになりました。新しいリクエストを送信するか、別の方法を使用してください。",
      },
    },
    errors: {
      noApprovers: "他にサインインしている端末がありません。代わりに認証アプリを使用してください。",
      tooManyRequests:
        "サインインリクエストが多すぎます。数分待つか、認証アプリを使用してください。",
      invalidCode: "コードが無効です。認証アプリを確認してもう一度お試しください。",
      invalidBackupCode: "バックアップコードが無効か、すでに使用済みです。",
      expired: "このサインインは期限切れです。パスワードを再入力してください。",
      tooManyAttempts: "間違ったコードの入力回数が多すぎます。パスワードを再入力してください。",
      temporarilyLocked: "間違ったコードの入力回数が多すぎます。15分待ってからもう一度お試しください。",
      fallback: "コードを確認できませんでした。もう一度お試しください。",
    },
    required: {
      title: "二要素認証を設定",
      description:
        "このサーバーでは、管理者はパスワードに加えて認証アプリのコードでサインインする必要があります。",
    },
    prompt: {
      title: "アカウントを保護",
      description:
        "二要素認証をオンにすると、パスワードが漏えいしても不正ログインを防げます。サインイン時にスマートフォンの認証アプリのコードも求められます。設定は1分ほどで完了します。",
      setup: "二要素認証を設定",
      settingsHint: "この設定はいつでも「設定 → セキュリティ」から変更できます。",
    },
    setup: {
      confirmPassword: "パスワードを確認",
      checking: "確認中…",
      startFailed: "二要素認証の設定を開始できませんでした。",
      scanStep:
        "<lead>1. このコードをスキャン</lead>してください（1Password、Google Authenticator、Authyなどの認証アプリを使用）。",
      qrLabel: "認証アプリ設定用コード",
      manualKey: "スキャンできない場合は、代わりにこのキーを入力してください: <key>{{key}}</key>",
      verifyStep: "2. 表示された6桁のコードを入力",
      turnOn: "二要素認証をオンにする",
      backupCodesIntro:
        "二要素認証がオンになりました。これらのバックアップコードを安全な場所に保存してください。認証アプリを紛失した際、各コードで1回ずつサインインできます。",
    },
    backupCodes: {
      listLabel: "バックアップコード",
      saved: "保存しました",
    },
  },
  mobile: {
    unexpectedSessionResponse:
      "サーバーからOvertChatとして期待される応答がありませんでした。プロキシやWi-Fiのサインイン画面が間に入っている可能性があります。",
    login: {
      approvalDescription:
        "サインイン済みのコンピューターまたは別の端末でOvertChatを開き、この番号を選択してください。",
      verifyFailed: "コードを確認できませんでした。",
      recoveryAlertMessage:
        "パスワードをリセットするには、サーバー管理者に連絡してください。ご自身が管理者の場合は、他の管理者に依頼することもできます。\n\nすべての管理者がロックアウトされた場合は、サーバー所有者がサーバー上で overtchat reset-password を実行できます。認証アプリを紛失した場合は overtchat reset-two-factor を実行してください。",
      changeServerShort: "変更",
      serverLabel: "サーバー: {{origin}}",
    },
    requiredTwoFactor: {
      description:
        "このサーバーでは、管理者はパスワードに加えて認証アプリのコードでサインインする必要があります。Web版で設定してから戻ってください。",
      setupOnWeb: "Web版で設定",
      doneSetup: "設定しました",
    },
    signInRequest: {
      screenTitle: "サインインリクエスト",
      expiredBody: "このサインインリクエストはすでに終了しています。応答済みか期限切れです。",
      footnote: "直前にサインインを試みていない場合は、誰かがあなたのパスワードを知っている可能性があります。",
      loadError: "サインインリクエストを読み込めませんでした。",
      answerError: "サインインリクエストに応答できませんでした。もう一度お試しください。",
    },
  },
};
