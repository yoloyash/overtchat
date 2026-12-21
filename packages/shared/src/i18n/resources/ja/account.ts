import type { Translation } from "../../catalog";

export const account: Translation["account"] = {
  title: "セキュリティ",
  signedInAs: "<email>{{email}}</email> としてサインイン中。",
  sso: {
    title: "サインイン",
    descriptionWithProvider:
      "{{provider}}でサインインしています。パスワードとサインイン保護はプロバイダー側で管理されます。",
    descriptionDefault:
      "IDプロバイダーでサインインしています。パスワードとサインイン保護はプロバイダー側で管理されます。",
  },
  password: {
    title: "パスワード",
    description: "パスワードを変更すると、他のすべてのセッションからサインアウトされます。",
    currentLabel: "現在のパスワード",
    newLabel: "新しいパスワード",
    newDescription: "8文字以上で入力してください。",
    updated: "パスワードを更新しました",
    submit: "パスワードを変更",
    changeFailed: "パスワードの変更に失敗しました",
  },
  twoFactor: {
    title: "二要素認証",
    descriptionRequired: "このサーバーの管理者は二要素認証を使用する必要があります。",
    descriptionRecommended:
      "推奨。パスワード入力後に、認証アプリのコード入力も求められます。",
    statusTitle: "ステータス",
    loadError: "二要素認証の状態を読み込めませんでした。",
    backupCodesIntro: "以前のバックアップコードは無効になりました。新しいコードを安全な場所に保存してください。",
    authenticatorTitle: "認証アプリ",
    enabledDescription:
      "オン。新しい場所からサインインする際、サインイン済みの端末から承認することもできます。端末を紛失した場合に備え、バックアップコードは安全な場所に保管してください。",
    newBackupCodes: "新しいバックアップコード",
    turnOff: "オフにする",
    enabledToast: "二要素認証がオンになりました",
    off: "オフ",
    setUp: "設定",
    disabledToast: "二要素認証がオフになりました",
    confirm: {
      passwordLabel: "パスワード",
      backupCodes: {
        title: "新しいバックアップコード",
        description: "現在のバックアップコードは無効になります。",
        submit: "新しいコードを作成",
        pending: "作成中…",
        error: "バックアップコードを作成できませんでした。",
      },
      disable: {
        title: "二要素認証をオフにする",
        description:
          "サインインにはパスワードのみが必要になります。登録した認証アプリとバックアップコードは無効になります。",
        submit: "オフにする",
        pending: "オフにしています…",
        error: "二要素認証をオフにできませんでした。",
      },
    },
  },
  mobile: {
    sso: {
      defaultProvider: "ご利用のIDプロバイダー",
      description: "パスワードとサインイン保護はプロバイダー側で管理されます。",
      signedInWith: "サインイン方法:",
    },
    password: {
      newHint: "8〜128文字で入力してください。",
      confirmLabel: "新しいパスワード（確認）",
      errors: {
        currentRequired: "現在のパスワードを入力してください。",
        invalidLength: "新しいパスワードは8〜128文字で入力してください。",
        mismatch: "新しいパスワードが一致しません。",
        changeFailed: "パスワードを変更できませんでした。",
      },
    },
    twoFactor: {
      on: "オン",
      manageTitle: "二要素認証を管理",
      manageDetail: "ブラウザーで認証アプリの設定や無効化を行います。",
    },
    emailLabel: "メールアドレス",
  },
};
