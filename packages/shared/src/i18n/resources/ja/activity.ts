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
    responses: "レスポンス",
    activePeople: "アクティブユーザー",
    input: "インプット",
    output: "アウトプット",
  },
  leaderboard: {
    title: "リーダーボード",
    trackingSince: "{{date}} から集計中",
    waitingForTracking: "最初のレスポンスの集計を待機中",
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
    responsesCompact: "{{responses}}件のレスポンス",
    chatTokensTitle: "{{tokens}} チャットトークン",
  },
  profile: {
    loadError: "アクティビティプロフィールを読み込めませんでした。",
    returnToLeaderboard: "リーダーボードへ戻る",
    memberSince: "{{date}} からメンバーに参加",
    tokenActivity: "トークンアクティビティ",
    trackedSince: "{{date}} から集計中",
    noTrackedResponses: "集計されたレスポンスはありません。",
    pastYear: "過去1年間",
    models: {
      title: "モデル",
      description: "モデル別のレスポンス割合",
      used_other: "{{count}} 回使用",
      empty: "まだモデルアクティビティがありません。",
      responsesLabel: "レスポンス",
    },
  },
  heatmap: {
    gridLabel: "過去一年間の{{name}}のトークンアクティビティ",
    dayLabel: "{{date}}: {{tokens}} チャットトークン、 {{responses}} レスポンス",
    tooltipTokens: "{{date}}: {{tokens}} トークン",
    tooltipResponses_other: "{{formatted}} 件のレスポンス",
  },
};
