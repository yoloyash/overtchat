import type { Translation } from "../../catalog";

export const app: Translation["app"] = {
  ui: {
    errorNotice: {
      dismiss: "Ignorer l’erreur",
      genericFallback: "Une erreur s’est produite. Veuillez réessayer.",
    },
    passwordInput: {
      show: "Afficher le mot de passe",
      hide: "Masquer le mot de passe",
    },
    toast: {
      dismiss: "Ignorer la notification",
    },
  },
  shell: {
    navigation: "Navigation",
    beta: "Bêta",
    avatarLabel: "Avatar de {{name}}",
  },
  error: {
    title: "Impossible de charger OvertChat",
    description:
      "Vérifiez votre connexion et que le serveur fonctionne, puis réessayez.",
    server: "Serveur : {{origin}}",
    changeServer: "Changer de serveur",
    changingServer: "Changement de serveur…",
    changeServerError:
      "Impossible de changer de serveur. Réessayez ou redémarrez l’application.",
    details: "Détails de l’erreur",
  },
  notFound: {
    title: "Page introuvable",
    backToChats: "Retour aux chats",
  },
  pending: {
    loadingSettings: "Chargement des paramètres…",
    activityMetrics: {
      chatTokens: "Tokens de chat",
      responses: "Réponses",
      activePeople: "Utilisateurs actifs",
    },
  },
  pages: {
    agents: {
      title: "Agents",
      emptyTitle: "Démarrez un agent dans un dossier",
      emptyDescription:
        "Ajoutez un dossier sur ce serveur ou via SSH, puis choisissez l’agent de programmation qui y travaille.",
      addWorkspace: "Ajouter un espace de travail",
    },
    library: {
      title: "Bibliothèque",
      description:
        "Fichiers issus de vos chats enregistrés. Réutilisez-les avec « Ajouter depuis la bibliothèque » dans n’importe quel chat.",
    },
    activity: {
      title: "Activité",
    },
    settings: {
      title: "Paramètres",
      close: "Fermer les paramètres",
    },
  },
  share: {
    defaultPageTitle: "Chat partagé · OvertChat",
    loading: "Chargement du chat partagé…",
    reload: "Recharger le chat partagé",
    meta: "Chat partagé · {{date}}",
    unavailableTitle: "Chat partagé indisponible",
    unavailableDescription: "Ce lien a été supprimé ou n’existe pas.",
    loadFailed: "Impossible de charger le chat partagé.",
  },
  accountMenu: {
    serverUpdateAvailable: "Mise à jour du serveur disponible",
    profile: "Profil",
    getMobileApp: "Obtenir l’app mobile",
    administration: "Administration",
    releaseNotes: "Notes de version",
    privacy: "Confidentialité",
    logOut: "Se déconnecter",
    logOutErrorTitle: "Échec de la déconnexion",
    logOutErrorFallback: "Réessayez dans un instant.",
    versionTooltip: "Application de bureau v{{desktopVersion}}",
    versionTooltipWithServer:
      "Application de bureau v{{desktopVersion}} · Serveur v{{serverVersion}}",
    updateDialog: {
      descriptionCompose:
        "Le serveur v{{version}} est disponible. Si votre fichier Compose épingle l’image de l’application, remplacez son tag par {{version}}. Exécutez ensuite ceci dans le répertoire Compose, avec podman compose si vous utilisez Podman.",
      descriptionHost:
        "Le serveur v{{version}} est disponible. Exécutez ceci sur l’hôte OvertChat.",
      commandLabel: "Commande de mise à jour d’OvertChat",
      copyCommand: "Copier la commande de mise à jour",
      commandCopied: "Commande de mise à jour copiée",
      copyErrorTitle: "Impossible de copier la commande de mise à jour",
      copyErrorFallback: "Copiez la commande manuellement.",
      viewReleaseNotes: "Voir les notes de version",
    },
  },
  desktopUpdate: {
    checking: "Vérification…",
    available: "Mise à jour de l’application de bureau disponible",
    downloading: "Téléchargement {{percent}} %",
    ready: "Mise à jour de l’application de bureau prête",
    installing: "Redémarrage…",
    error: "Réessayer la mise à jour de l’application de bureau",
    blocked: "La mise à jour nécessite votre attention",
    unsupported: "Voir les options de mise à jour",
    check: "Rechercher des mises à jour",
    download: "Télécharger la mise à jour",
    downloadsLink: "Téléchargements de l’application de bureau",
    unavailableTitle: "Mise à jour de l’application de bureau indisponible",
    unavailableFallback: "Recherchez une version compatible plus tard.",
    failedTitle: "Impossible de mettre à jour l’application de bureau",
    failedFallback: "Réessayez.",
    confirmTitle: "Mise à jour prête",
    confirmDescription: "Redémarrer pour installer la v{{version}} ?",
    later: "Plus tard",
    updateAndRestart: "Mettre à jour et redémarrer",
  },
  windowControls: {
    groupLabel: "Contrôles de la fenêtre",
    minimizeLabel: "Réduire la fenêtre",
    minimizeTitle: "Réduire",
    maximizeLabel: "Agrandir la fenêtre",
    maximizeTitle: "Agrandir",
    restoreLabel: "Restaurer la fenêtre",
    restoreTitle: "Restaurer",
    closeLabel: "Fermer la fenêtre",
    closeTitle: "Fermer",
  },
  desktopShell: {
    connecting: "Connexion…",
    connect: {
      title: "Connectez-vous à votre serveur",
      description:
        "Saisissez l’adresse à laquelle vous ouvrez OvertChat dans votre navigateur.",
      localRegionLabel: "Serveurs sur cet ordinateur",
      localTitle: "Sur cet ordinateur",
      checkAgain: "Vérifier à nouveau",
      looking: "Recherche d’OvertChat…",
      noneFound:
        "Aucun serveur local trouvé. Vous pouvez saisir une adresse ci-dessous.",
      found: "OvertChat trouvé sur cet ordinateur.",
      serverVersion: "OvertChat {{version}}",
      serverUpdateRequired: "Mise à jour du serveur requise",
      desktopUpdateRequired: "Mise à jour de l’application de bureau requise",
      connectAction: "Se connecter",
      addressLabel: "Adresse du serveur",
      continue: "Continuer",
      noServerYet:
        "Vous n’avez pas encore de serveur ? <setup>Installez-en un</setup>",
      errors: {
        connectFailed: "Impossible de se connecter au serveur. Réessayez.",
        addressRequired: "Saisissez l’adresse de votre serveur.",
      },
    },
    reasons: {
      addressRequired:
        "Saisissez une adresse de serveur, par exemple chat.example.com.",
      untrustedCertificate:
        "{{host}} utilise un certificat auquel cet ordinateur ne fait pas confiance.",
      timeout: "{{host}} a mis trop de temps à répondre.",
      noAnswer:
        "Aucune réponse de {{host}}. Vérifiez l’adresse et que le serveur fonctionne.",
      notOvertchat:
        "{{host}} a répondu, mais ce n’est pas un serveur OvertChat.",
      redirected:
        "{{host}} a redirigé vers une autre adresse. Saisissez directement l’URL finale du serveur.",
      serverOutdatedVersion:
        "{{host}} exécute OvertChat {{version}}. Mettez à jour le serveur pour utiliser l’application de bureau.",
      serverOutdatedUnknown:
        "{{host}} exécute une ancienne version d’OvertChat. Mettez à jour le serveur pour utiliser l’application de bureau.",
      appOutdatedVersion:
        "{{host}} exécute OvertChat {{version}}, plus récent que cette application. Mettez à jour l’application de bureau.",
      appOutdatedUnknown:
        "{{host}} exécute une version d’OvertChat plus récente que cette application. Mettez à jour l’application de bureau.",
    },
    problem: {
      unreachableTitle: "Impossible de joindre {{host}}",
      serverOutdatedTitle: "{{host}} nécessite une mise à jour",
      serverOutdatedVersion:
        "Il exécute OvertChat {{version}}, que cette application ne peut pas utiliser. Mettez à jour le serveur, puis réessayez.",
      serverOutdatedUnknown:
        "Il exécute une ancienne version d’OvertChat, que cette application ne peut pas utiliser. Mettez à jour le serveur, puis réessayez.",
      appOutdatedTitle: "Cette application nécessite une mise à jour",
      appOutdatedVersion:
        "{{host}} exécute OvertChat {{version}}, plus récent que ce que cette application prend en charge. Mettez à jour l’application de bureau.",
      appOutdatedUnknown:
        "{{host}} exécute une version d’OvertChat plus récente que ce que cette application prend en charge. Mettez à jour l’application de bureau.",
      checkFailed:
        "Impossible de vérifier le serveur. Réessayez ou changez l’adresse.",
      checking: "Vérification…",
      tryAgain: "Réessayer",
      changeServer: "Changer de serveur",
    },
  },
  desktopNative: {
    menu: {
      about: "À propos de {{name}}",
      checkForUpdates: "Rechercher les mises à jour…",
      settingsMac: "Réglages…",
      settings: "Paramètres",
      changeServer: "Changer de serveur…",
      services: "Services",
      hide: "Masquer {{name}}",
      hideOthers: "Masquer les autres",
      showAll: "Tout afficher",
      quitNamed: "Quitter {{name}}",
      quit: "Quitter",
      exit: "Quitter",
      file: "Fichier",
      newChat: "Nouveau chat",
      closeWindow: "Fermer la fenêtre",
      edit: "Édition",
      undo: "Annuler",
      redo: "Rétablir",
      cut: "Couper",
      copy: "Copier",
      paste: "Coller",
      pasteAndMatchStyle: "Coller et adapter le style",
      delete: "Supprimer",
      selectAll: "Tout sélectionner",
      speech: "Parole",
      startSpeaking: "Commencer la lecture",
      stopSpeaking: "Arrêter la lecture",
      view: "Présentation",
      toggleSidebar: "Afficher/masquer la barre latérale",
      search: "Rechercher",
      reload: "Recharger",
      forceReload: "Forcer le rechargement",
      toggleDevTools: "Afficher/masquer les outils de développement",
      actualSize: "Taille réelle",
      zoomIn: "Zoom avant",
      zoomOut: "Zoom arrière",
      toggleFullScreen: "Activer/désactiver le plein écran",
      go: "Aller",
      back: "Précédent",
      forward: "Suivant",
      window: "Fenêtre",
      minimize: "Réduire",
      zoom: "Zoom",
      bringAllToFront: "Tout ramener au premier plan",
      help: "Aide",
      website: "Site web d’OvertChat",
      reportIssue: "Signaler un problème",
    },
    updates: {
      title: "Mises à jour de l’application de bureau",
      ready: "La version de l’application de bureau v{{version}} est prête à être installée.",
      available: "La version de l’application de bureau v{{version}} est disponible.",
      downloading:
        "Téléchargement de la version de l’application de bureau v{{version}} en arrière-plan.",
      none: "Aucune mise à jour compatible de l’application de bureau n’est disponible.",
      installed: "Version de l’application de bureau installée : v{{version}}",
      later: "Plus tard",
      restart: "Redémarrer pour mettre à jour",
      download: "Télécharger la mise à jour",
      ok: "OK",
      failedTitle: "Impossible de mettre à jour l’application de bureau",
      failedDetail: "Essayez de rechercher à nouveau les mises à jour.",
      failed: "Impossible de mettre à jour l’application de bureau. Réessayez.",
      needsNewerServer:
        "Cette mise à jour de l’application de bureau nécessite un serveur plus récent. Mettez d’abord à jour votre serveur OvertChat, ou demandez à son administrateur, puis recherchez à nouveau les mises à jour de l’application de bureau.",
      serverNotSupportedYet:
        "La dernière version de l’application de bureau ne prend pas encore en charge ce serveur. Réessayez lorsqu’une version compatible de l’application de bureau sera disponible.",
    },
    signIn: {
      doneTitle: "Vous êtes connecté",
      doneDetail: "Vous pouvez fermer cet onglet et revenir à OvertChat.",
      failedTitle: "La connexion ne s’est pas terminée",
      failedDetail:
        "Revenez à OvertChat pour voir ce qui s’est passé et réessayez.",
    },
    aboutTagline: "Chat auto-hébergé pour modèles locaux et hébergés.",
  },
  mobileAppDialog: {
    title: "OvertChat sur votre téléphone",
    description: "Obtenez l’application ou connectez-vous sur votre téléphone.",
    closeLabel: "Fermer la fenêtre de l’application mobile",
    tabsLabel: "Application mobile",
    getAppTab: "Obtenir l’application",
    connectTab: "Connecter votre téléphone",
    platformLabel: "Plateforme du téléphone",
    downloadQrLabel: "Code QR de téléchargement {{store}}",
    getItOn: "Disponible sur {{store}}",
    scanWithCamera: "Scannez avec l’appareil photo de votre téléphone.",
    serverAddress: "Adresse du serveur",
    copyServerAddress: "Copier l’adresse du serveur",
    serverAddressCopied: "Adresse du serveur copiée",
    copyErrorTitle: "Impossible de copier l’adresse",
    copyErrorDescription:
      "Sélectionnez et copiez manuellement l’adresse du serveur.",
    localOnlyHint:
      "Pour utiliser OvertChat sur d’autres appareils, exécutez <code>overtchat setup</code> et choisissez <emphasis>Sur mon réseau domestique</emphasis>. Ouvrez ensuite l’adresse réseau affichée.",
    serverQrLabel: "Code QR de connexion au serveur",
    scanWithApp: "Scannez avec OvertChat.",
  },
  onboarding: {
    title: "Bienvenue dans OvertChat",
    description:
      "Quelques étapes rapides pour préparer votre espace de travail.",
    firstModelTitle: "Ajoutez votre premier modèle",
    firstModelDescription:
      "Anthropic, Google Gemini ou tout service compatible avec l’API OpenAI.",
    addModel: "Ajouter un modèle",
    addAnother: "En ajouter un autre",
    inviteTitle: "Invitez un coéquipier",
    inviteDescription:
      "Ignorez cette étape si vous êtes le seul utilisateur d’OvertChat.",
    addUser: "Ajouter un utilisateur",
    optional: "(facultatif)",
    continueToChat: "Continuer vers les chats",
    skipForNow: "Ignorer pour l’instant",
  },
  alertsIntro: {
    blocked:
      "Votre navigateur bloque les notifications pour ce site. Autorisez-les, puis activez les alertes dans les paramètres.",
    promptWithAgents:
      "Soyez prévenu lorsqu’un agent a besoin de vous ou qu’une réponse est prête.",
    prompt: "Soyez prévenu lorsqu’une réponse est prête.",
    enable: "Activer les notifications",
    ariaLabel: "Alertes",
  },
  modelPicker: {
    auto: "Auto",
    autoDescription: "Choisit un modèle par message selon vos règles et le défaut",
    selectModel: "Sélectionner un modèle",
    noModels: "Aucun modèle configuré",
    triggerWithThinking: "{{label}}, réflexion {{level}}",
    thinking: "Réflexion",
    reasoningLevel: {
      off: "désactivée",
      on: "activée",
      minimal: "minimale",
      low: "faible",
      medium: "moyenne",
      high: "élevée",
      xhigh: "très élevée",
      max: "maximale",
    },
    reasoningOptionDefault: "{{level}} (par défaut)",
    clearDefault: "Effacer la valeur par défaut",
    setAsDefault: "Définir par défaut",
    clearDefaultTitle:
      "Les nouveaux chats utiliseront le premier modèle disponible",
    setAsDefaultTitle: "Utiliser {{model}} pour les nouveaux chats",
    noMatches: "Aucun modèle ne correspond à <query>{{query}}</query>.",
    defaultModelDescription: "Modèle par défaut des nouveaux chats",
    defaultBadge: "Par défaut",
    modelsHeading: "Modèles",
    closeModelSearch: "Fermer la recherche de modèles",
    closeSearch: "Fermer la recherche",
    searchModels: "Rechercher des modèles",
    searchPlaceholder: "Rechercher des modèles",
    searchInputLabel: "Rechercher des modèles",
  },
  mobile: {
    welcome: {
      tagline: "Votre chat. Votre API. Vos données.",
      getStarted: "Commencer",
    },
    server: {
      title: "Se connecter à un serveur",
      subtitle:
        "Saisissez l’adresse de votre serveur ou scannez-la depuis l’application web.",
      urlLabel: "URL du serveur",
      connect: "Se connecter",
      connecting: "Connexion…",
      scanQrCode: "Scanner le code QR",
      errors: {
        emptyUrl: "Saisissez l’URL d’un serveur.",
        invalidUrl: "Saisissez une adresse de serveur HTTP ou HTTPS valide.",
        httpStatus: "Le serveur a renvoyé {{status}}.",
        notOvertChat: "Cela ne ressemble pas à un serveur OvertChat.",
        unreachable:
          "Impossible de joindre ce serveur. Vérifiez l’adresse et votre connexion, puis réessayez.",
      },
    },
    qrScanner: {
      title: "Scanner le code QR du serveur",
      instructions:
        "Sur le web, ouvrez votre menu de compte → Obtenir l’app mobile → Connecter votre téléphone.",
      footer: "Scannez pour vous connecter.",
      checkingPermission: "Vérification de l’autorisation de la caméra…",
      permissionPrompt:
        "Autorisez l’accès à la caméra pour scanner le code QR de votre serveur. Vous pouvez aussi revenir en arrière et saisir l’adresse manuellement.",
      allowCamera: "Autoriser la caméra",
      openSettings: "Ouvrir les paramètres",
      errors: {
        checkPermission:
          "Impossible de vérifier l’autorisation de la caméra. Réessayez ou saisissez l’adresse du serveur manuellement.",
        notServerAddress:
          "Ce code n’est pas une adresse de serveur. Ouvrez Connecter votre téléphone dans la fenêtre mobile de l’application web et scannez ce code.",
        localOnly:
          "Cette adresse ne fonctionne que sur le serveur. Exécutez overtchat setup et choisissez « Sur mon réseau domestique », puis ouvrez l’adresse réseau pour scanner à nouveau.",
        cameraMount:
          "Impossible de démarrer la caméra. Réessayez ou saisissez l’adresse du serveur manuellement.",
        openPermissions:
          "Impossible d’ouvrir les autorisations de la caméra. Activez l’accès à la caméra dans les paramètres de votre appareil ou saisissez l’adresse manuellement.",
      },
    },
    errorBoundary: {
      title: "Une erreur s’est produite",
      body: "Cet écran n’a pas pu s’afficher. Si le problème persiste, mettez à jour l’application.",
      goBack: "Revenir en arrière",
    },
    selectionSheet: {
      closeLabel: "Fermer {{title}}",
      searchPlaceholder: "Rechercher",
      noMatches: "Aucune option correspondante",
      searchLabel: "Rechercher",
    },
    notifications: {
      serverUpdateRequired:
        "Mettez à jour votre serveur OvertChat pour activer les notifications.",
      saveFailed:
        "Impossible d’enregistrer les paramètres de notification sur votre serveur. Réessayez.",
      channels: {
        chatResponses: "Réponses de chat",
        agentActivity: "Activité des agents",
        signInRequests: "Demandes de connexion",
      },
      permissionDisabled:
        "Les notifications sont désactivées dans les paramètres de votre téléphone. Activez-les, puis réessayez.",
      notConfigured:
        "Cette version de l’application n’est pas configurée pour les notifications push.",
      registerFailed:
        "Impossible de s’inscrire aux notifications push. Vérifiez votre connexion et la configuration push de l’application.",
      introTitle: "Sachez quand c’est prêt",
      introBody:
        "Soyez prévenu lorsque votre réponse est prête, lorsqu’un agent a besoin de vous ou termine, ou lorsque quelqu’un se connecte à votre compte.",
      enableFailedTitle: "Impossible d’activer les notifications",
      enableFailedFallback: "Réessayez dans Paramètres → Notifications.",
      updateFailed: "Impossible de mettre à jour les notifications.",
      syncFailed: "Impossible de synchroniser les notifications.",
    },
  },
};
