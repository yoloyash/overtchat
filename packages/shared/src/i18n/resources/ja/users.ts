
import type { Translation } from "../../catalog";

export const users: Translation["users"] = {
  page: {
    title: "ユーザー",
    description: "このサーバーにサインインできるユーザーを管理します。",
    addUser: "ユーザーを追加",
  },
  list: {
    title: "メンバー",
    configured_other: "{{count}}人のユーザーが設定されています。",
    columns: {
      name: "名前",
      email: "メールアドレス",
      role: "ロール",
      twoFactor: "二要素認証",
      created: "作成日",
      actions: "操作",
    },
    roleForLabel: "{{email}}のロール",
    twoFactorOn: "オン",
    twoFactorOff: "オフ",
    currentUser: "現在のユーザー",
    resetPassword: "パスワードをリセット",
    resetTwoFactor: "二要素認証をリセット",
  },
  roles: {
    user: "ユーザー",
    admin: "管理者",
  },
  toast: {
    deletedTitle: "ユーザーを削除しました",
    deleteErrorFallback: "ユーザーの削除に失敗しました。",
    adminGrantedTitle: "管理者権限を付与しました",
    adminRemovedTitle: "管理者権限を削除しました",
    roleChangeErrorFallback: "ロールを変更できませんでした。",
    createdTitle: "ユーザーを作成しました",
    createErrorFallback: "ユーザーの作成に失敗しました",
    passwordResetTitle: "パスワードをリセットしました",
    passwordResetDescription: "{{email}}はすべての端末からサインアウトされました。",
    twoFactorResetTitle: "二要素認証をリセットしました",
    twoFactorResetDescription: "{{email}}はパスワードでサインインし、二要素認証を再設定できます。",
  },
  roleDialog: {
    grantTitle: "管理者権限を付与しますか？",
    removeTitle: "管理者権限を削除しますか？",
    grantDescription:
      "<email>{{email}}</email> は、ユーザー・モデル・エージェントワークスペースの管理（このサーバーからのコード実行やSSH接続を含む）ができるようになります。対象ユーザーはすべての端末からサインアウトされます。",
    removeDescription:
      "<email>{{email}}</email> は管理者機能を利用できなくなります。実行中のエージェントは停止し、すべての端末からサインアウトされます。",
    makeAdmin: "管理者にする",
    makeUser: "ユーザーにする",
  },
  deleteDialog: {
    title: "ユーザーを削除しますか？",
    description:
      "<email>{{email}}</email> はサインインできなくなります。既存のチャットやプロジェクトは削除されません。",
  },
  addDialog: {
    ssoDescription: "このメールアドレスを使い、{{provider}}でサインインします。",
    passwordDescription: "パスワードは別の安全な方法で共有してください。後から本人が変更できます。",
    passwordLabel: "パスワード",
    nameLabel: "名前",
    emailLabel: "メールアドレス",
    roleLabel: "ロール",
    roleAriaLabel: "ロール",
  },
  resetPasswordDialog: {
    description:
      "{{email}}の新しいパスワードを設定します。対象ユーザーはすべての端末からサインアウトされます。パスワードは安全な方法で個別に共有してください（本人がセキュリティ設定から変更できます）。",
    currentPasswordLabel: "あなたの現在のパスワード",
    replacementPasswordLabel: "新しいパスワード",
    confirmPasswordLabel: "新しいパスワード（確認）",
    mismatchError: "新しいパスワードが一致しません。",
    errorFallback: "パスワードのリセットに失敗しました。",
    networkError: "パスワードをリセットできませんでした。接続を確認してもう一度お試しください。",
    resetting: "リセット中…",
    title: "パスワードをリセット",
    submit: "パスワードをリセット",
  },
  resetTwoFactorDialog: {
    description:
      "スマートフォンの紛失時などに、{{email}}の認証アプリとバックアップコードを削除します。対象ユーザーはすべての端末からサインアウトされ、セキュリティ設定から二要素認証を再設定できます。",
    errorFallback: "二要素認証のリセットに失敗しました。",
    networkError: "二要素認証をリセットできませんでした。接続を確認してもう一度お試しください。",
    title: "二要素認証をリセット",
    submit: "二要素認証をリセット",
    currentPasswordLabel: "あなたの現在のパスワード",
    resetting: "リセット中…",
  },
  mobile: {
    roles: {
      administrator: "管理者",
    },
    list: {
      searchLabel: "メンバーを検索",
      emptyTitle: "一致するメンバーがいません",
      emptyDetail: "別の名前またはメールアドレスを試してください。",
    },
    detail: {
      fallbackTitle: "ユーザー",
      notFound: "ユーザーはもう存在しません。",
      roleSelfAdmin: "管理者 · あなた",
      selfPasswordHint: "ご自身のパスワードはセキュリティ設定から変更してください。",
      accountSection: "アカウント",
      createdLabel: "作成日",
      roleLabel: "ロール",
    },
    create: {
      passwordDescription:
        "初期パスワードは安全な方法で個別に共有してください。本人がセキュリティ設定から変更できます。",
      initialPasswordLabel: "初期パスワード",
      submit: "ユーザーを作成",
      backToUsers: "ユーザー一覧に戻る",
      errors: {
        nameAndEmailRequired: "名前とメールアドレスを入力してください。",
        invalidPasswordLength: "初期パスワードは8〜128文字で入力してください。",
        createFailed: "ユーザーを作成できませんでした。",
      },
      created: "ユーザーを作成しました",
    },
    roleDialog: {
      grantMessage:
        "{{email}}は、このサーバー・ユーザー・コーディングエージェントを管理できるようになります。対象ユーザーはすべての端末からサインアウトされます。",
      removeMessage:
        "{{email}}は管理者機能を利用できなくなり、実行中のエージェントは停止し、すべての端末からサインアウトされます。",
      confirm: "ロールを変更",
      updated: "ロールを更新しました",
    },
    resetPassword: {
      description:
        "対象ユーザーはすべての端末からサインアウトされます。新しいパスワードは安全な方法で個別に共有してください。",
      submit: "ユーザーのパスワードをリセット",
      errors: {
        invalidLength: "パスワードは8〜128文字で入力してください。",
        mismatch: "新しいパスワードが一致しません。",
        failed: "パスワードをリセットできませんでした。",
        currentRequired: "現在のパスワードを入力してください。",
      },
    },
    deleteDialog: {
      action: "ユーザーを削除",
      message:
        "{{email}}はサインインできなくなります。既存のチャットやプロジェクトは削除されません。",
      failed: "ユーザーを削除できませんでした。",
    },
  },
};
