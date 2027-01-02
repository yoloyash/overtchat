import type { Translation } from "../../catalog";

export const services: Translation["services"] = {
  page: {
    title: "Services",
    description:
      "Gérez les fournisseurs de recherche et de services vocaux de ce serveur. Les services locaux sont installés avec overtchat setup.",
    loading: "Chargement des services…",
    loadError: "Impossible de charger les services du serveur.",
  },
  capabilities: {
    search: {
      title: "Recherche web",
      description: "Choisissez le premier fournisseur qu’OvertChat essaie.",
      providerLabel: "Fournisseur de recherche web",
      updatedTitle: "Recherche web mise à jour",
      updateErrorTitle: "Impossible de mettre à jour la recherche web",
      providers: {
        bundled: "SearXNG auto-hébergé",
        brave: "API Brave Search",
        keenable: "API Keenable Search",
        searxng: "API SearXNG",
        specstream: "API SpecStream Search",
        disabled: "Désactivé",
      },
    },
    tts: {
      title: "Synthèse vocale",
      description:
        "Choisissez le fournisseur utilisé par tout le monde sur ce serveur.",
      providerLabel: "Fournisseur de synthèse vocale",
      updatedTitle: "Synthèse vocale mise à jour",
      updateErrorTitle: "Impossible de mettre à jour la synthèse vocale",
      providers: {
        bundled: "Kokoro auto-hébergé",
        "openai-compatible": "API compatible OpenAI",
        disabled: "Désactivé",
      },
    },
    stt: {
      title: "Transcription vocale",
      description:
        "Choisissez le fournisseur utilisé par tout le monde sur ce serveur.",
      providerLabel: "Fournisseur de transcription vocale",
      updatedTitle: "Transcription vocale mise à jour",
      updateErrorTitle: "Impossible de mettre à jour la transcription vocale",
      providers: {
        bundled: "Parakeet auto-hébergé",
        "openai-compatible": "API compatible OpenAI",
        disabled: "Désactivé",
      },
    },
  },
  fields: {
    providerTitle: "Fournisseur",
    bundledMissingDescription:
      "{{provider}} n’est pas installé sur ce serveur. Exécutez : overtchat setup",
    providerOptionNotInstalled: "{{provider}} — Non installé",
    apiBaseUrlTitle: "URL de base de l’API",
    apiKeyTitle: "Clé API",
    apiKeyConfiguredDescription:
      "Une clé est configurée. Laissez ce champ vide pour la conserver.",
    keenableKeyConfiguredDescription:
      "Une clé est configurée. Laissez ce champ vide pour la conserver. Avec sa politique de données par défaut, Keenable journalise la requête, les résultats, l’IP du serveur et l’agent utilisateur, avec ou sans clé, sans durée de conservation fixe.",
    keenableKeyOptionalDescription:
      "Facultatif. Sans clé keen_, OvertChat utilise l’accès à l’API Keenable sans clé, soumis à une limite de débit. Avec sa politique de données par défaut, Keenable journalise la requête, les résultats, l’IP du serveur et l’agent utilisateur, avec ou sans clé, sans durée de conservation fixe.",
    searchOrderTitle: "Ordre de recherche",
    searchOrderDescription:
      "Si votre fournisseur principal échoue, OvertChat essaie des fournisseurs de recherche gratuits.",
    modelTitle: "Modèle",
    defaultVoiceTitle: "Voix par défaut",
  },
  actions: {
    testing: "Test en cours…",
    testConnection: "Tester la connexion",
  },
  errors: {
    updateUnchanged: "Le fournisseur n’a pas été modifié.",
    connectFailed: "Impossible de se connecter au fournisseur.",
    loadCapabilitiesFailed: "Impossible de charger les capacités du serveur.",
    serviceRequestFailed: "Impossible de terminer la requête de service.",
  },
  voice: {
    title: "Voix en temps réel",
    description:
      "Conversations vocales en direct et interruptibles utilisant les fournisseurs vocaux ci-dessus et le modèle de chat sélectionné.",
    statusTitle: "Statut",
    configuredLabel: "Configurée",
    configuredDescription:
      "Les chats vocaux en temps réel sont disponibles sur ce serveur.",
    notInstalledLabel: "Non installée",
    notInstalledDescription:
      "Exécutez overtchat setup et activez les chats vocaux en temps réel.",
    needsSttLabel: "Nécessite la transcription vocale",
    needsSttDescription:
      "Choisissez un fournisseur de transcription vocale ci-dessus.",
    needsTtsLabel: "Nécessite la synthèse vocale",
    needsTtsDescription:
      "Choisissez un fournisseur de synthèse vocale ci-dessus.",
    incompleteSetupLabel: "Configuration incomplète",
    incompleteSetupDescription:
      "Exécutez overtchat setup pour réparer la configuration de la voix en temps réel.",
  },
  mobile: {
    list: {
      sectionTitle: "Services du serveur",
      sectionDescription:
        "Ces fournisseurs sont utilisés par tout le monde sur ce serveur.",
    },
    status: {
      needsSetup: "Configuration requise",
      unavailable: "Indisponible",
      disabled: "Désactivé",
    },
    voice: {
      rowTitle: "Chats vocaux",
      readyDetail: "Prêt pour les chats vocaux en direct.",
      unavailableDetail:
        "Nécessite l’installation de la voix en temps réel et la configuration de fournisseurs vocaux. Exécutez overtchat setup sur l’hôte pour l’installer ou le réparer.",
    },
    detail: {
      fallbackTitle: "Service",
      notFound: "Service introuvable.",
      providerDescription:
        "Les modifications affectent tout le monde sur ce serveur.",
      notInstalledDetail:
        "Exécutez overtchat setup sur le serveur pour installer ce service.",
      apiKeySavedHint:
        "Une clé est enregistrée. Laissez vide pour la conserver.",
      apiKeyEmptyHint: "Saisissez la clé de votre fournisseur.",
      searchFallbackNote:
        "Lorsque le fournisseur de recherche principal échoue, OvertChat essaie des fournisseurs de recherche gratuits.",
      save: "Enregistrer le service",
      saved: "Service enregistré",
    },
  },
};
