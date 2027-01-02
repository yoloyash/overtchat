import type { Translation } from "../../catalog";

export const profile: Translation["profile"] = {
  title: "プロフィール",
  description: "このサーバーの他のユーザーにどのように表示されるかを設定します。",
  viewActivity: "アクティビティプロフィールを表示",
  identity: {
    title: "基本情報",
    description: "あなたのプロフィールはリーダーボードやアクティビティページに表示されます。",
  },
  preview: {
    title: "プレビュー",
    description: "編集に合わせて更新されます。",
    subtitle: "アクティビティプロフィール",
  },
  displayName: {
    title: "表示名",
    description: "他の人があなたを識別しやすい名前を入力してください。",
  },
  avatarUrl: {
    title: "アバターURL",
    description: "任意です。画像への直リンクを指定してください。",
  },
  updated: "プロフィールを更新しました",
  save: "プロフィールを保存",
  errors: {
    nameRequired: "表示名は必須です。",
    invalidAvatarUrl: "アバターURLは http:// または https:// で始まる必要があります。",
    updateFailed: "プロフィールの更新に失敗しました。",
  },
  mobile: {
    identityDescription: "このサーバー上のユーザーに表示されます。",
    avatarUrlHint: "画像への直リンク（任意）。",
    saved: "プロフィールを保存しました",
    errors: {
      nameRequired: "表示名を入力してください。",
      invalidAvatarUrl: "HTTPまたはHTTPSの画像URLを入力してください。",
      saveFailed: "プロフィールを保存できませんでした。",
    },
  },
};
