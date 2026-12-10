import type { Translation } from "../../catalog";

export const tools: Translation["tools"] = {
  page: {
    title: "Outils",
    description:
      "Contrôlez les capacités des modèles, connectez vos comptes et ajoutez des serveurs d’outils externes.",
  },
  builtIn: {
    title: "Outils intégrés",
    description: "Les outils désactivés sont retirés des requêtes de chat.",
    webSearch: {
      title: "Recherche web",
      description:
        "Autorisez les modèles compatibles à effectuer des recherches web et à récupérer des pages. Désactiver ceci désactive aussi l’action Rechercher dans les chats.",
      toggleLabel: "Activer la recherche web",
    },
  },
  interactiveUi: {
    title: "Interface interactive",
    description:
      "Les modèles compatibles affichent des graphiques, tableaux, formulaires et cartes interactifs avec OpenUI. L’accès aux outils à la demande est recommandé.",
    toolAccessTitle: "Accès aux outils",
    toolAccessDescription:
      "À la demande charge les instructions OpenUI lorsqu’un message nécessite une interface, ou lorsque vous en demandez une depuis le menu + ou /openui. Toujours disponible ajoute environ 6 800 tokens à chaque requête.",
    toolAccessLabel: "Accès à l’outil d’interface interactive",
  },
  accessChoice: {
    alwaysAvailable: "Toujours disponible",
    onDemand: "À la demande",
  },
  connectors: {
    title: "Connecteurs",
    description:
      "Connectez vos propres comptes pour que les modèles puissent les utiliser dans vos chats. L’accès aux outils à la demande est recommandé.",
    loading: "Chargement des connecteurs…",
    loadError: "Impossible de charger les connecteurs.",
    status: {
      signInEnded: "Connexion terminée",
      connected: "Connecté",
    },
    google: {
      unconfiguredAdmin:
        "Configurez l’accès à Google pour ce serveur avant qu’un utilisateur puisse se connecter.",
      unconfiguredUser:
        "Non configuré sur ce serveur. Demandez à un administrateur de configurer l’accès à Google.",
      needsReconnect:
        "Google a mis fin à l’accès pour {{email}}. Reconnectez-vous pour continuer à l’utiliser.",
      signInOnce: "Connectez-vous une fois pour associer {{services}}.",
      disconnecting: "Déconnexion…",
      disconnect: "Déconnecter",
      changeAccess: "Modifier l’accès",
      reconnect: "Reconnecter",
      connect: "Connecter",
      accessSettings: "Paramètres d’accès à Google",
      setUp: "Configurer",
      disconnectedTitle: "Google déconnecté",
      disconnectErrorTitle: "Impossible de déconnecter Google",
      disconnectErrorFallback: "Le compte est toujours connecté.",
    },
    integrations: {
      gmail: {
        description:
          "Autorisez les modèles à rechercher, lire et organiser votre courrier, et à rédiger des e-mails que vous enverrez.",
        toolAccess:
          "Le mode « À la demande » charge la compétence de messagerie lorsqu’un message nécessite l’accès à votre courrier ou lorsque vous saisissez /gmail. Le mode « Toujours disponible » ajoute environ 1 100 tokens à chaque requête.",
      },
      calendar: {
        description:
          "Autorisez les modèles à consulter votre agenda et à ajouter, modifier ou supprimer des événements.",
        toolAccess:
          "Le mode « À la demande » charge la compétence d’agenda lorsqu’un message nécessite l’accès à votre agenda ou lorsque vous saisissez /calendar. Le mode « Toujours disponible » ajoute environ 900 tokens à chaque requête.",
      },
    },
    row: {
      notPartOfSignIn: "Ne fait pas partie de cette connexion.",
      toolAccessLabel: "Accès à l’outil {{name}}",
      sendingTitle: "Envoi",
      sendingWithoutAskingDescription:
        "Un modèle peut envoyer des e-mails en votre nom sans demander. Le courrier qu’il lit peut tenter de le manipuler pour lui faire envoyer un e-mail.",
      sendingAskFirstDescription:
        "Un modèle rédige un e-mail et vous l’envoyez.",
      sendingLabel: "Envoi de {{name}}",
      askFirst: "Demander d’abord",
      withoutAsking: "Sans demander",
      updateErrorTitle: "Impossible de modifier {{name}}",
      updateErrorFallback: "Le paramètre n’a pas été enregistré.",
    },
    connectGoogle: {
      title: "Connecter Google",
      description:
        "Connectez-vous avec Google, puis revenez ici avec le résultat.",
      connectedTitle: "{{services}} connecté",
      partialDescription:
        "{{services}} n’a pas été autorisé sur la page de Google. Modifiez l’accès pour l’ajouter.",
      connectErrorFallback: "Impossible de connecter Google. Réessayez.",
      chooseTitle: "Choisissez ce qu’il faut connecter",
      signInTitle: "Se connecter avec Google",
      signInInstructions:
        "Autorisez l’accès en cochant les cases affichées par Google. Si Google indique que cette application n’a pas été vérifiée, continuez quand même. S’il indique que l’accès est bloqué, un administrateur doit d’abord ajouter votre adresse Google comme utilisateur test.",
      startSignInError: "Impossible de démarrer la connexion. Réessayez.",
      chooseAtLeastOne: "Choisissez au moins un élément à connecter.",
      openSignIn: "Ouvrir la connexion Google",
      copyAddressTitle: "Copiez l’adresse de la page sur laquelle vous arrivez",
      copyAddressDescription:
        "Votre navigateur affichera une page inaccessible. C’est normal. Copiez son adresse complète, qui commence par <url>{{prefix}}</url>.",
      pasteTitle: "Collez-la ici",
      pasteLabel: "Adresse depuis votre navigateur",
      startAgain: "Recommencer",
      connecting: "Connexion…",
    },
    googleAccess: {
      title: "Accès à Google",
      description:
        "Tous les utilisateurs de ce serveur se connectent à Google via un client OAuth de votre propre projet Google Cloud. Créez-en un de type Application de bureau, saisissez-le ici, puis ajoutez l’adresse Google de chaque utilisateur aux utilisateurs test du projet. <guide>Guide de configuration</guide>",
      loadError: "Impossible de charger l’accès à Google.",
      savedTitle: "Accès à Google enregistré",
      saveErrorFallback: "Impossible d’enregistrer l’accès à Google.",
      removedTitle: "Accès à Google supprimé",
      removeErrorFallback: "Impossible de supprimer l’accès à Google.",
      confirmRemoval:
        "Supprimer l’accès à Google ? La connexion Google de tous les utilisateurs de ce serveur sera supprimée, et aucun utilisateur ne pourra se connecter tant qu’il n’est pas configuré à nouveau.",
      clientIdLabel: "ID client",
      clientIdChangeWarning:
        "Un ID client différent déconnecte tous les utilisateurs jusqu’à ce qu’ils se reconnectent.",
      clientSecretLabel: "Secret client",
      clientSecretPlaceholder:
        "Laissez vide pour conserver le secret enregistré",
    },
  },
  mcp: {
    available: {
      title: "Serveurs MCP",
      description:
        "Choisissez les serveurs MCP activés dans vos chats. Vous pouvez en changer un pour un seul chat depuis le menu + ou avec /mcp.",
      emptyDescription:
        "Demandez à un administrateur de connecter un serveur d’outils.",
      enableErrorTitle: "Impossible d’activer le serveur MCP",
      disableErrorTitle: "Impossible de désactiver le serveur MCP",
      toggleErrorFallback: "Votre préférence n’a pas été modifiée.",
      enableLabel: "Activer {{name}} pour mes chats",
      disableLabel: "Désactiver {{name}} pour mes chats",
    },
    health: {
      check: "Vérifier",
      checkTitle: "Cliquez pour vérifier la connexion",
      checking: "Vérification…",
      checkingTitle: "Vérification de la connexion…",
      toolCount_one: "{{count}} outil",
      toolCount_many: "{{count}} outils",
      toolCount_other: "{{count}} outils",
      toolsOn_one: "{{on}} sur {{count}} outil activé",
      toolsOn_many: "{{on}} sur {{count}} outils activés",
      toolsOn_other: "{{on}} sur {{count}} outils activés",
      workingTitle_one:
        "Opérationnel — {{count}} outil découvert en {{elapsedMs}} ms",
      workingTitle_many:
        "Opérationnel — {{count}} outils découverts en {{elapsedMs}} ms",
      workingTitle_other:
        "Opérationnel — {{count}} outils découverts en {{elapsedMs}} ms",
      down: "Indisponible",
    },
    manage: {
      title: "Gérer les serveurs MCP",
      description:
        "Connectez des serveurs d’outils externes et choisissez qui peut les utiliser. Les commandes s’exécutent dans l’environnement du serveur OvertChat.",
      addServer: "Ajouter un serveur",
      emptyDescription:
        "Connectez un serveur pour rendre ses outils disponibles dans les chats.",
      availableTo: "Disponible pour",
      availableToLabel: "Disponibilité de {{name}}",
      availability: {
        everyone: "Tout le monde",
        admins: "Administrateurs uniquement",
        disabled: "Désactivé",
      },
      availabilityErrorTitle:
        "Impossible de modifier la disponibilité du serveur MCP",
      availabilityErrorFallback: "Le serveur n’a pas été modifié.",
      deletedTitle: "Serveur MCP supprimé",
      deleteErrorFallback: "Impossible de supprimer le serveur MCP",
      deleteDialogTitle: "Supprimer le serveur MCP ?",
      deleteDialogDescription:
        "<name>{{name}}</name> et sa configuration seront supprimés.",
    },
    editor: {
      backToTools: "Retour aux outils",
      editTitle: "Modifier le serveur MCP",
      addTitle: "Ajouter un serveur MCP",
      documentation: "Documentation MCP",
      connectionTitle: "Connexion",
      connectionDescription:
        "Nommez ce serveur et choisissez comment OvertChat s’y connecte.",
      nameLabel: "Nom",
      namePlaceholder: "Nom du serveur MCP",
      transportTitle: "Transport",
      transportDescription:
        "Exécutez un processus local ou connectez-vous à un serveur HTTP.",
      localProcessTitle: "Processus local",
      localProcessDescription:
        "Configurez la commande et l’environnement utilisés pour démarrer ce serveur.",
      commandLabel: "Commande à lancer",
      argumentsLabel: "Arguments",
      addArgument: "Ajouter un argument",
      argumentValueLabel: "Valeur de l’argument {{index}}",
      removeArgumentRow: "Supprimer la ligne d’arguments",
      envVarsLabel: "Variables d’environnement",
      keyPlaceholder: "Clé",
      valuePlaceholder: "Valeur",
      addEnvVar: "Ajouter une variable d’environnement",
      removeEnvVarRow: "Supprimer la ligne de variables d’environnement",
      envPassthroughLabel: "Transmission de variables d’environnement",
      addVariable: "Ajouter une variable",
      passthroughValueLabel: "Valeur de transmission {{index}}",
      removePassthroughRow: "Supprimer la ligne de transmission de variables",
      workingDirectoryLabel: "Répertoire de travail",
      httpConnectionTitle: "Connexion HTTP",
      httpConnectionDescription:
        "Configurez l’adresse du serveur et l’authentification facultative.",
      serverUrlLabel: "URL du serveur",
      httpHeadersLabel: "En-têtes HTTP",
      headerPlaceholder: "En-tête",
      addHeader: "Ajouter un en-tête",
      removeHttpHeaderRow: "Supprimer la ligne d’en-têtes HTTP",
      envHeadersLabel: "En-têtes HTTP depuis des variables d’environnement",
      envVarPlaceholder: "Variable d’environnement",
      addEnvHeader: "Ajouter un en-tête de variable d’environnement",
      removeEnvHeaderRow:
        "Supprimer la ligne d’en-têtes HTTP issus de variables d’environnement",
      bearerTokenEnvVarLabel: "Variable d’environnement du Bearer Token",
      validationFallback: "Vérifiez la configuration du serveur.",
      updatedTitle: "Serveur MCP mis à jour",
      addedTitle: "Serveur MCP ajouté",
      saveErrorFallback: "Impossible d’enregistrer le serveur MCP",
      toolsTitle: "Outils",
      toolsDescription:
        "Désactivez les outils que les modèles ne doivent pas avoir. Un outil désactivé est absent de tous les chats, pour tout le monde.",
      toolsLoading: "Connexion au serveur pour lister ses outils…",
      toolsLoadError: "Impossible de lister les outils de ce serveur : {{error}}",
      toolsRetry: "Réessayer",
      toolsEmpty: "Ce serveur n’a aucun outil.",
      toolSwitchLabel: "Donner {{name}} aux modèles",
    },
    emptyTitle: "Aucun serveur MCP disponible",
    loadError: "Impossible de charger les serveurs MCP.",
    loading: "Chargement des serveurs MCP…",
  },
  mobile: {
    webSearchDetail:
      "Autorisez les modèles compatibles à effectuer des recherches web et à récupérer des pages.",
    interactiveUiDescription:
      "Les modèles compatibles affichent des graphiques, tableaux, formulaires et cartes interactifs avec OpenUI. L’accès aux outils à la demande est recommandé. Enregistré sur cet appareil.",
    interactiveUiToolAccessDetail:
      "À la demande charge les instructions OpenUI lorsqu’un message nécessite une interface, ou lorsque vous en demandez une depuis le menu +. Toujours disponible ajoute environ 6 800 tokens à chaque requête.",
    connectedToolsTitle: "Outils connectés",
    connectedToolsDescription:
      "Choisissez les serveurs MCP activés dans vos chats. Vous pouvez en changer un pour un seul chat depuis Ajouter au chat.",
    manageMcpDetail:
      "Ajoutez ou configurez des serveurs d’outils dans votre navigateur.",
    emptyTitle: "Aucun outil connecté",
    emptyDetail:
      "Un administrateur peut ajouter des serveurs d’outils sur le web.",
    savedOnDevice: "Enregistré sur cet appareil.",
    administrationTitle: "Administration",
  },
};
