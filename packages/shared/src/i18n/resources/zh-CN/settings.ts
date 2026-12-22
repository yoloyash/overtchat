import type { Translation } from "../../catalog";

export const settings: Translation["settings"] = {
  general: {
    title: "通用",
    description: "这些偏好设置保存在此浏览器中。",
    messages: {
      title: "消息",
      description: "选择对话中显示哪些信息。",
      expandActivity: {
        title: "展开思考和工具",
        description: "自动展开每条回复的思考过程和工具步骤，无需点击。",
      },
      messageStats: {
        title: "消息统计",
        description: "在助手消息上显示 token 数量和速度统计。",
        toggle: "显示消息统计",
      },
      contextMeter: {
        title: "上下文用量",
        description: "在对话顶栏显示上下文窗口的使用情况。",
        toggle: "显示上下文用量",
      },
      sessionCost: {
        title: "会话费用",
        description: "在对话顶栏显示本次会话的费用。",
        toggle: "显示会话费用",
      },
    },
  },
  appearance: {
    title: "外观",
    description: "选择 OvertChat 的外观和阅读体验。",
    display: {
      title: "显示",
      description: "保存在此设备上。",
    },
    theme: {
      title: "主题",
      description: "使用固定主题，或跟随系统设置。",
      light: "浅色",
      dark: "深色",
      system: "跟随系统",
    },
    accent: {
      title: "强调色",
      description: "为此设备上的界面着色。默认为橄榄绿。",
    },
    font: {
      title: "界面字体",
      description: "选择整个应用使用的字体。",
      system: "系统字体",
    },
    chatWidth: {
      title: "对话宽度",
      description:
        "在此设备上，将对话和智能体会话显示在居中的列中、更宽的列中，或铺满整个宽度。",
      default: "标准",
      wide: "较宽",
      full: "全宽",
    },
    language: {
      title: "语言",
      description: "选择此设备上的界面语言。",
      system: "跟随系统",
    },
  },
  alerts: {
    title: "提醒",
    description: "当对话回复在后台完成时提醒你。仅限此设备，且仅在 OvertChat 打开时有效。",
    descriptionWithAgents: "当对话回复在后台完成，或智能体需要你处理、完成或失败时提醒你。仅限此设备，且仅在 OvertChat 打开时有效；否则会通知你的手机。",
    sound: {
      title: "播放提示音",
      description: "回复完成时播放一声简短的提示音。",
      descriptionWithAgents: "简短的提示音：智能体需要你处理时音调上扬，智能体或回复完成时音调下降。",
    },
    system: {
      title: "系统通知",
      description: "窗口在后台时显示。",
      descriptionWithAgents: "窗口在后台时显示。窗口在前台时，智能体提醒会改为显示在角落。",
      unsupported: "系统通知需要通过 HTTPS 访问的受支持浏览器，或使用桌面应用。",
      blocked: "请在浏览器或系统设置中允许此网站发送通知，然后重新打开此开关。",
    },
  },
  nav: {
    ariaLabel: "设置",
    pageSelectLabel: "设置页面",
    groups: {
      preferences: "偏好设置",
      account: "账号",
      administration: "管理",
    },
    items: {
      general: "通用",
      personalization: "个性化",
      tools: "工具",
      profile: "个人资料",
      security: "安全",
      data: "数据",
      models: "模型",
      services: "服务",
      agents: "智能体",
      users: "用户",
    },
  },
  pairs: {
    keyLabel: "{{label}} 键 {{index}}",
    valueLabel: "{{label}} 值 {{index}}",
  },
  mobile: {
    common: {
      openInBrowser: "在浏览器中打开",
    },
    unsaved: {
      title: "放弃更改？",
      message: "你的更改尚未保存。",
      keepEditing: "继续编辑",
      discard: "放弃",
    },
    errors: {
      requestFailed: "无法完成请求。",
      openBrowserFailed: "无法打开浏览器",
      adminRequired: "需要管理员权限。",
      settingUnavailable: "此设置不可用。请检查服务器版本。",
      serviceNotInstalled: "此服务未安装。请在服务器上运行 overtchat setup。",
    },
    index: {
      yourProfile: "你的个人资料",
      chatAndTools: "对话与工具",
      notifications: "通知",
      dataAndBackups: "数据与备份",
      adminDescription: "此处的更改会影响此服务器上的所有人。",
      agentConnections: "智能体连接",
      appGroup: "应用",
      server: "服务器",
      about: "关于",
      signOutFailed: "无法退出登录。",
    },
    about: {
      appVersion: "应用版本",
      unknown: "未知",
      build: "构建号",
      development: "开发版",
      serverVersion: "服务器版本",
    },
    server: {
      connectedServer: "已连接的服务器",
      address: "地址",
      openInBrowser: "在浏览器中打开服务器",
      changeDescription: "更换服务器会在此设备上退出登录。",
      confirmTitle: "更换服务器？",
      confirmMessage: "选择其他服务器前，你将在当前设备上退出登录。",
      changeServer: "更换服务器",
    },
    chat: {
      messagesDescription: "此设备的显示偏好设置。",
      expandActivityDetail: "自动展开每条回复的思考过程和工具步骤，无需轻点。",
      messageStatsDetail: "在回复下方显示日期和时间、token 数量和生成速度。",
      contextMeterDetail: "在对话顶栏显示上下文窗口环形指示器。",
      sessionCostDetail: "在有定价信息时，在用量详情中显示已记录费用。",
    },
    notifications: {
      responsesTitle: "回复",
      responsesDescription: "仅适用于此设备以及此服务器上的当前账号。",
      chatResponsesTitle: "对话回复",
      chatResponsesDetail: "当已保存的对话回复就绪时通知。",
      agentActivityTitle: "智能体动态",
      agentActivityDetail: "当智能体需要批准或回答、完成或失败时通知。",
      signInRequestsTitle: "登录请求",
      signInRequestsDetail: "直接在此手机上批准账号登录，无需输入验证码。",
      privacyTitle: "隐私",
      showPreviewsTitle: "显示预览",
      showPreviewsDetail:
        "包含对话标题和文本、智能体会话名称、智能体询问或回复内容以及正在登录的浏览器或应用。预览内容会经由 Expo 以及 Apple 或 Google 转发，并可能显示在锁屏界面上。",
      phoneSettingsTitle: "手机通知设置",
      phoneSettingsDetail: "权限、提示音和锁屏显示方式",
      securityTitle: "安全",
    },
    appearance: {
      searchFont: "搜索界面字体",
      searchLanguage: "搜索语言",
    },
  },
};
