import type { Translation } from "../../catalog";

export const common: Translation["common"] = {
  actions: {
    add: "Ajouter",
    back: "Retour",
    cancel: "Annuler",
    clearSearch: "Effacer la recherche",
    close: "Fermer",
    continue: "Continuer",
    copy: "Copier",
    create: "Créer",
    delete: "Supprimer",
    dismiss: "Ignorer",
    done: "Terminé",
    download: "Télécharger",
    edit: "Modifier",
    notNow: "Pas maintenant",
    open: "Ouvrir",
    remove: "Retirer",
    rename: "Renommer",
    retry: "Réessayer",
    save: "Enregistrer",
    saveChanges: "Enregistrer les modifications",
    send: "Envoyer",
    showCountMore: "Afficher {{count}} de plus",
    showLess: "Afficher moins",
    showMore: "Afficher plus",
    tryAgain: "Réessayer",
  },
  states: {
    copied: "Copié",
    creating: "Création…",
    deleting: "Suppression…",
    loading: "Chargement…",
    removing: "Retrait…",
    saving: "Enregistrement…",
    searching: "Recherche…",
    sending: "Envoi…",
    untitled: "Sans titre",
    updating: "Mise à jour…",
    uploading: "Envoi…",
    working: "En cours…",
  },
  markdown: {
    copyCode: "Copier le code",
    downloadFile: "Télécharger le fichier",
    downloadDiagram: "Télécharger le diagramme",
    downloadDiagramAsSvg: "Télécharger le diagramme en SVG",
    downloadDiagramAsPng: "Télécharger le diagramme en PNG",
    downloadDiagramAsMmd: "Télécharger le diagramme en MMD",
    viewFullscreen: "Afficher en plein écran",
    exitFullscreen: "Quitter le plein écran",
    copyTable: "Copier le tableau",
    copyTableAsMarkdown: "Copier le tableau au format Markdown",
    copyTableAsCsv: "Copier le tableau au format CSV",
    copyTableAsTsv: "Copier le tableau au format TSV",
    downloadTable: "Télécharger le tableau",
    downloadTableAsCsv: "Télécharger le tableau au format CSV",
    downloadTableAsMarkdown: "Télécharger le tableau au format Markdown",
    imageNotAvailable: "Image indisponible",
    downloadImage: "Télécharger l’image",
    openExternalLink: "Ouvrir le lien externe ?",
    externalLinkWarning:
      "Vous êtes sur le point de visiter un site web externe.",
    close: "Fermer",
    copyLink: "Copier le lien",
    copied: "Copié",
    openLink: "Ouvrir le lien",
    callouts: {
      note: "Remarque",
      tip: "Astuce",
      important: "Important",
      warning: "Avertissement",
      caution: "Attention",
    },
  },
  toastRegionLabel: "Notifications",
  relativeTime: {
    justNow: "À l’instant",
    justNowInline: "à l’instant",
    minutesAgo: "il y a {{minutes}} min",
    hoursAgo: "il y a {{hours}} h",
    yesterday: "Hier",
    yesterdayInline: "hier",
    daysAgo: "il y a {{days}} j",
  },
  errors: {
    generic: "Une erreur s’est produite. Veuillez réessayer.",
    signInRequired: "Connectez-vous pour continuer.",
    permissionDenied:
      "Vous n’avez pas l’autorisation d’effectuer cette action.",
    tooManyRequests: "Trop de requêtes. Réessayez dans un instant.",
    requestFailed: "Impossible de terminer la requête. Veuillez réessayer.",
    speech: {
      stt: {
        disabled: "La dictée est désactivée sur ce serveur.",
        notConfigured: "La dictée n’a pas été configurée sur ce serveur.",
        unreachable:
          "Impossible de joindre le service de transcription. Réessayez dans un instant.",
        timeout:
          "Le service de transcription a mis trop de temps à répondre. Réessayez.",
        providerAuth:
          "Le service de transcription a refusé les identifiants du serveur. Demandez à un administrateur de vérifier les paramètres vocaux.",
        rateLimited:
          "Le service de transcription est occupé. Réessayez dans un instant.",
        invalidResponse:
          "Le service de transcription a renvoyé une réponse non valide. Réessayez.",
        unavailable:
          "Le service de transcription est temporairement indisponible. Réessayez dans un instant.",
      },
      tts: {
        disabled: "La lecture à voix haute est désactivée sur ce serveur.",
        notConfigured:
          "La lecture à voix haute n’a pas été configurée sur ce serveur.",
        unreachable:
          "Impossible de joindre le service de lecture vocale. Réessayez dans un instant.",
        timeout:
          "Le service de lecture vocale a mis trop de temps à répondre. Réessayez.",
        providerAuth:
          "Le service de lecture vocale a refusé les identifiants du serveur. Demandez à un administrateur de vérifier les paramètres vocaux.",
        rateLimited:
          "Le service de lecture vocale est occupé. Réessayez dans un instant.",
        invalidResponse:
          "Le service de lecture vocale a renvoyé une réponse non valide. Réessayez.",
        unavailable:
          "Le service de lecture vocale est temporairement indisponible. Réessayez dans un instant.",
      },
    },
  },
  mobile: {
    sheet: {
      backdropLabel: "Fermer",
      backdropHint: "Touchez pour fermer",
      handleLabel: "Poignée de la feuille",
      handleHint: "Faites glisser vers le haut ou le bas pour redimensionner",
    },
    errors: {
      shareChangeFailed: "Impossible de modifier le partage du chat.",
      sharePreviewFailed: "Impossible de prévisualiser ce chat.",
      loadChats: "Impossible de charger les chats ({{status}})",
      renameFailed: "Impossible de renommer ({{status}})",
      updatePinFailed: "Impossible de mettre à jour l’épingle ({{status}})",
      deleteFailed: "Impossible de supprimer ({{status}})",
      moveFailed: "Impossible de déplacer ({{status}})",
      forkFailed: "Impossible de dupliquer ({{status}})",
      loadProjects: "Impossible de charger les projets ({{status}})",
      loadProject: "Impossible de charger le projet ({{status}})",
      createFailed: "Impossible de créer ({{status}})",
      updateFailed: "Impossible de mettre à jour ({{status}})",
      loadProjectFiles:
        "Impossible de charger les fichiers du projet ({{status}})",
      searchFailedStatus: "Échec de la recherche ({{status}})",
      loadChat: "Impossible de charger le chat ({{status}})",
      loadModels: "Impossible de charger les modèles ({{status}})",
      loadDefaultModel: "Impossible de charger le modèle par défaut",
      saveDefaultModel: "Impossible d’enregistrer le modèle par défaut",
      loadCapabilities: "Impossible de charger les capacités du serveur.",
      loadSignInOptions: "Impossible de charger les options de connexion.",
      loadTwoFactorStatus:
        "Impossible de charger l’état de l’authentification à deux facteurs.",
    },
  },
};
