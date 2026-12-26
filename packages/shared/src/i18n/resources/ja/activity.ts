import type { Translation } from "../../catalog";

export const activity: Translation["activity"] = {
  periods: {
    "7d": "7日",
    "30d": "30日",
    all: "全期間",
  },
  metrics: {
    loading: "読み込み中",
    chatTokens: "チャットトークン",
    responses: "応答",
    activePeople: "アクティブユーザー",
    input: "入力",
    output: "出力",
  },
  leaderboard: {
    title: "リーダーボード",
    trackingSince: "{{date}} から集計中",
    waitingForTracking: "最初の応答の集計を待機中",
    periodLabel: "集計期間",
    people: "ユーザー",
    rankedByChatTokens: "トークン数のランキング",
    columns: {
      rank: "ランク",
      person: "ユーザー",
    },
    loadError: "アクティビティを読み込めませんでした。",
    empty: "この期間のアクティビティはありません。",
    rankLabel: "{{rank}}位",
    responsesCompact: "{{responses}}件の応答",
    chatTokensTitle: "{{tokens}} チャットトークン",
  },
  profile: {
    loadError: "アクティビティプロフィールを読み込めませんでした。",
    returnToLeaderboard: "リーダーボードへ戻る",
    memberSince: "{{date}} から参加",
    tokenActivity: "トークンアクティビティ",
    trackedSince: "{{date}} から集計中",
    noTrackedResponses: "集計された応答はありません。",
    pastYear: "過去1年間",
    models: {
      title: "モデル",
      description: "モデル別の応答割合",
      used_other: "{{count}}件のモデルを使用",
      empty: "まだモデルアクティビティがありません。",
      responsesLabel: "応答",
    },
  },
  heatmap: {
    gridLabel: "過去1年間の{{name}}のトークンアクティビティ",
    dayLabel: "{{date}}: チャットトークン {{tokens}}、応答 {{responses}}件",
    tooltipTokens: "{{date}}: {{tokens}} トークン",
    tooltipResponses_other: "{{formatted}} 件の応答",
  },
};
