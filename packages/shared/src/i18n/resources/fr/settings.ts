import type { Translation } from "../../catalog";

export const settings: Translation["settings"] = {
  general: {
    title: "Général",
    description: "Préférences enregistrées pour ce navigateur.",
    messages: {
      title: "Messages",
      description: "Choisissez les détails qui apparaissent dans vos chats.",
      expandActivity: {
        title: "Montrer la réflexion et les outils",
        description:
          "Ouvre sans clic la réflexion et les étapes d’outils de chaque réponse.",
      },
      messageStats: {
        title: "Statistiques des messages",
        description:
          "Affiche le nombre de tokens et la vitesse sur les messages de l’assistant.",
        toggle: "Afficher les statistiques des messages",
      },
      contextMeter: {
        title: "Jauge de contexte",
        description:
          "Affiche l’utilisation de la fenêtre de contexte dans l’en-tête du chat.",
        toggle: "Afficher la jauge de contexte",
      },
      sessionCost: {
        title: "Coût de la session",
        description: "Affiche le coût de la session dans l’en-tête du chat.",
        toggle: "Afficher le coût de la session",
      },
      thinkingStyle: {
        title: "Style de réflexion",
        description: "Choisissez comment la ligne d’état s’anime pendant qu’une réponse réfléchit ou utilise des outils.",
        options: {
          plain: "Sobre",
          words: "Jeu de mots",
          blob: "Goutte",
          decode: "Décodage",
        },
      },
    },
  },
  appearance: {
    title: "Apparence",
    description: "Choisissez l’apparence et la lisibilité d’OvertChat.",
    display: {
      title: "Affichage",
      description: "Enregistré sur cet appareil.",
    },
    theme: {
      title: "Thème",
      description: "Utilisez un thème fixe ou suivez le réglage du système.",
      light: "Clair",
      dark: "Sombre",
      system: "Système",
    },
    accent: {
      title: "Couleur d’accentuation",
      description:
        "Teinte l’interface sur cet appareil. Olive est la valeur par défaut.",
    },
    font: {
      title: "Police de l’interface",
      description: "Choisissez la police utilisée dans toute l’application.",
      system: "Système",
    },
    language: {
      title: "Langue",
      description: "Choisissez la langue de l’interface sur cet appareil.",
      system: "Système",
    },
  },
  alerts: {
    title: "Alertes",
    description:
      "Lorsqu’une réponse est prête en arrière-plan. Uniquement sur cet appareil, et uniquement tant qu’OvertChat est ouvert.",
    descriptionWithAgents:
      "Lorsqu’une réponse est prête en arrière-plan, et lorsqu’un agent a besoin de vous, se termine ou échoue. Uniquement sur cet appareil, et uniquement tant qu’OvertChat est ouvert ; sinon, votre téléphone est prévenu.",
    sound: {
      title: "Jouer un son",
      description: "Un bref carillon lorsqu’une réponse est terminée.",
      descriptionWithAgents:
        "Un bref carillon : montant lorsqu’un agent a besoin de vous, descendant lorsqu’il a terminé ou qu’une réponse est prête.",
    },
    system: {
      title: "Notifications système",
      description: "Affichées lorsque la fenêtre est en arrière-plan.",
      descriptionWithAgents:
        "Affichées lorsque la fenêtre est en arrière-plan. Au premier plan, les alertes d’agents apparaissent dans le coin.",
      unsupported:
        "Les notifications système nécessitent un navigateur compatible en HTTPS ou l’application de bureau.",
      blocked:
        "Autorisez les notifications pour ce site dans votre navigateur ou vos paramètres système, puis réactivez cette option.",
    },
  },
  nav: {
    ariaLabel: "Paramètres",
    pageSelectLabel: "Page des paramètres",
    groups: {
      preferences: "Préférences",
      account: "Compte",
      administration: "Administration",
    },
    items: {
      general: "Général",
      personalization: "Personnalisation",
      tools: "Outils",
      profile: "Profil",
      security: "Sécurité",
      data: "Données",
      models: "Modèles",
      services: "Services",
      agents: "Agents",
      users: "Utilisateurs",
    },
  },
  pairs: {
    keyLabel: "Clé {{label}} {{index}}",
    valueLabel: "Valeur {{label}} {{index}}",
  },
  mobile: {
    common: {
      openInBrowser: "Ouvrir dans le navigateur",
    },
    unsaved: {
      title: "Abandonner les modifications ?",
      message: "Vos modifications n’ont pas été enregistrées.",
      keepEditing: "Continuer les modifications",
      discard: "Abandonner",
    },
    errors: {
      requestFailed: "Impossible de terminer la requête.",
      openBrowserFailed: "Impossible d’ouvrir le navigateur",
      adminRequired: "Un accès administrateur est requis.",
      settingUnavailable:
        "Ce paramètre est indisponible. Vérifiez la version de votre serveur.",
      serviceNotInstalled:
        "Ce service n’est pas installé. Exécutez overtchat setup sur le serveur.",
    },
    index: {
      yourProfile: "Votre profil",
      chatAndTools: "Chat et outils",
      notifications: "Notifications",
      dataAndBackups: "Données et sauvegardes",
      adminDescription:
        "Les modifications ici affectent tout le monde sur ce serveur.",
      agentConnections: "Connexions aux agents",
      appGroup: "Application",
      server: "Serveur",
      about: "À propos",
      signOutFailed: "Impossible de vous déconnecter.",
    },
    about: {
      appVersion: "Version de l’application",
      unknown: "Inconnue",
      build: "Compilation",
      development: "Développement",
      serverVersion: "Version du serveur",
      rate: "Évaluer OvertChat",
    },
    server: {
      connectedServer: "Serveur connecté",
      address: "Adresse",
      openInBrowser: "Ouvrir le serveur dans le navigateur",
      changeDescription: "Changer de serveur vous déconnecte sur cet appareil.",
      confirmTitle: "Changer de serveur ?",
      confirmMessage:
        "Vous serez déconnecté sur cet appareil avant de choisir un autre serveur.",
      changeServer: "Changer de serveur",
    },
    chat: {
      messagesDescription: "Préférences d’affichage pour cet appareil.",
      expandActivityDetail:
        "Ouvre sans toucher la réflexion et les étapes d’outils de chaque réponse.",
      messageStatsDetail:
        "Date et heure, nombre de tokens et vitesse de génération sous les réponses.",
      contextMeterDetail:
        "Anneau de la fenêtre de contexte dans l’en-tête du chat.",
      sessionCostDetail:
        "Coût enregistré dans les détails d’utilisation, lorsque les tarifs sont disponibles.",
      thinkingStyleDetail: "Comment la ligne d’état s’anime pendant qu’une réponse réfléchit ou utilise des outils.",
    },
    notifications: {
      responsesTitle: "Réponses",
      responsesDescription: "Pour cet appareil et ce compte sur ce serveur.",
      chatResponsesTitle: "Réponses de chat",
      chatResponsesDetail: "Lorsqu’une réponse de chat enregistrée est prête.",
      agentActivityTitle: "Activité des agents",
      agentActivityDetail:
        "Lorsqu’un agent a besoin d’une approbation ou d’une réponse, se termine ou échoue.",
      signInRequestsTitle: "Demandes de connexion",
      signInRequestsDetail:
        "Approuvez les connexions à votre compte depuis ce téléphone au lieu de saisir un code.",
      privacyTitle: "Confidentialité",
      showPreviewsTitle: "Afficher les aperçus",
      showPreviewsDetail:
        "Inclure le titre et le texte des chats, le nom des sessions d’agents, les questions ou réponses des agents, ainsi que le navigateur ou l’application qui se connecte. Les aperçus passent par Expo et Apple ou Google et peuvent apparaître sur votre écran verrouillé.",
      phoneSettingsTitle: "Paramètres de notification du téléphone",
      phoneSettingsDetail:
        "Autorisation, sons et visibilité sur l’écran verrouillé",
      securityTitle: "Sécurité",
    },
    appearance: {
      searchFont: "Rechercher une police d’interface",
      searchLanguage: "Rechercher une langue",
    },
  },
};
