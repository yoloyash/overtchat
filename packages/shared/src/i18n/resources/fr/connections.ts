import type { Translation } from "../../catalog";

export const connections: Translation["connections"] = {
  page: {
    title: "Agents",
    description:
      "Exécutez des agents de programmation dans des dossiers de projet sur ce serveur ou via SSH.",
    supportedAgentsLabel: "Agents compatibles : {{providers}}.",
    addWorkspace: "Ajouter un espace de travail",
  },
  host: {
    title: "Hôte d’agents",
    statusOnline: "{{name}} · En ligne",
    statusOffline: "{{name}} · Hors ligne",
    notSetUp: "Non configuré",
    loadError: "Impossible de charger l’état du connecteur hôte.",
    subtitle: "Agents locaux et SSH · connecteur hôte",
    subtitleWithVersion: "Agents locaux et SSH · connecteur hôte {{version}}",
    pairAgain: "Appairer à nouveau",
    removeConnector: "Supprimer le connecteur hôte",
    uninstalledTitle: "Hôte OvertChat",
    uninstalledDescription:
      "Non installé. Exécutez overtchat setup sur ce serveur ou appairez un connecteur sur un autre ordinateur.",
    pairConnector: "Appairer un connecteur",
    pairingErrorFallback: "Impossible de créer un code d’appairage.",
    upgradeAvailable: "Le connecteur hôte {{version}} est disponible",
    upgradeDescription:
      "Exécutez cette commande sur l’hôte du connecteur. Elle met à jour le binaire et redémarre le service sans modifier l’appairage ni les paramètres existants.",
    upgradeCommandLabel: "Commande de mise à jour du connecteur hôte",
    copyUpgradeCommand: "Copier la commande de mise à jour du connecteur",
    update: "Mettre à jour",
    updating: "Mise à jour…",
    updateFailedManual:
      "Vous pouvez aussi lancer la mise à jour dans un terminal sur {{name}} :",
    updateDialogTitle: "Mettre à jour {{name}} ?",
    updateDialogDescription:
      "Le connecteur hôte de <name>{{name}}</name> est mis à jour vers la version {{version}}, puis redémarré. Les agents qui s’y exécutent sont interrompus.",
    updateErrorFallback: "Impossible de lancer la mise à jour.",
    installTitle: "Installer le connecteur hôte",
    installDescription:
      "Exécutez cette commande dans un terminal sur l’ordinateur qui héberge vos agents de programmation et vos projets. Il peut s’agir d’un autre ordinateur que le serveur.",
    installCommandLabel: "Commande d’installation du connecteur hôte",
    copyInstallCommand: "Copier la commande du connecteur",
    waitingForConnection: "En attente de connexion…",
    infoLabel: "À propos du connecteur hôte",
    infoTitle: "Connecteur hôte",
    infoDescription:
      "Permet à OvertChat d’utiliser les binaires d’agents, les projets et les hôtes SSH de l’ordinateur où il s’exécute : ce serveur ou votre propre ordinateur. Il n’établit que des connexions sortantes vers OvertChat.",
    viewInstallerSource: "Voir la source de l’installateur",
  },
  machines: {
    title: "Machines",
    summary_one: "{{count}} machine · {{online}} en ligne",
    summary_many: "{{count}} machines · {{online}} en ligne",
    summary_other: "{{count}} machines · {{online}} en ligne",
    managed: "Configurée par overtchat setup",
    overSsh: "Via SSH depuis {{name}}",
    windowsUnsupported:
      "Le connecteur hôte n’est pas encore disponible sous Windows",
    addMachine: "Ajouter une machine",
    installConnector: "Installer le connecteur",
    addWorkspaceOn: "Ajouter un espace de travail sur {{name}}",
    pairAgainDescription:
      "Exécutez cette commande dans un terminal sur {{name}} pour la reconnecter. Ses espaces de travail et ses chats sont conservés.",
    installOnMachineTitle: "Installer le connecteur hôte sur {{name}}",
    installOnMachineDescription:
      "Exécutez cette commande dans un terminal sur {{name}} (Linux ou macOS). Les agents s’y exécutent ensuite sur la machine elle-même plutôt que via SSH, avec les comptes et les outils de votre propre session. Ses espaces de travail et ses chats sont conservés ; tout ce qui s’y exécute encore via SSH est arrêté.",
    connected: "{{name}} connectée",
    installingTitle: "Installation du connecteur hôte sur {{name}}",
    installingDescription:
      "L’installateur s’exécute sur {{name}} via SSH. Cela peut prendre quelques minutes, et vous pouvez quitter cette page. Les agents s’y exécutent ensuite sur la machine elle-même, avec les comptes et les outils de votre propre session. Ses espaces de travail et ses chats sont conservés ; tout ce qui s’y exécute encore via SSH est arrêté.",
    installing: "Installation…",
    installFailedManual:
      "Vous pouvez aussi exécuter la commande d’installation dans un terminal sur {{name}} (Linux ou macOS) :",
    linkedThrough: "Via {{name}}, par SSH",
    linkConnecting: "Connexion via {{name}}…",
    linkDown: "{{via}} ne parvient pas à joindre {{name}} par SSH et réessaie.",
  },
  workspaces: {
    title: "Espaces de travail d’agents",
    available_one: "{{count}} espace de travail disponible",
    available_many: "{{count}} espaces de travail disponibles",
    available_other: "{{count}} espaces de travail disponibles",
    loadError: "Impossible de charger les agents.",
    empty: "Aucun espace de travail d’agents ajouté",
    agentCount_one: "{{count}} agent",
    agentCount_many: "{{count}} agents",
    agentCount_other: "{{count}} agents",
    sessionCount_one: "{{count}} session",
    sessionCount_many: "{{count}} sessions",
    sessionCount_other: "{{count}} sessions",
    removeWorkspace: "Supprimer l’espace de travail",
    removeWorkspaceLabel: "Supprimer l’espace de travail {{name}}",
    notTested: "Non testé",
    testAgent: "Tester l’agent",
    testAgentLabel: "Tester {{provider}} dans {{workspace}}",
  },
  toast: {
    testSuccessTitle: "Connexion opérationnelle",
    testSuccessDescription_one: "{{provider}} {{version}} · {{count}} modèle",
    testSuccessDescription_many: "{{provider}} {{version}} · {{count}} modèles",
    testSuccessDescription_other:
      "{{provider}} {{version}} · {{count}} modèles",
    testErrorTitle: "Échec du test de connexion",
    testErrorFallback: "Le test de connexion a échoué.",
    connectorRemoved: "connecteur hôte supprimé",
    workspaceRemoved: "Espace de travail supprimé",
    detachErrorFallback: "Impossible de détacher l’élément.",
    workspaceAddedWithErrorsTitle:
      "Espace de travail ajouté avec des erreurs d’agents",
    workspaceAddedWithErrorsDescription_one:
      "{{count}} agent connecté ; {{failed}} en échec.",
    workspaceAddedWithErrorsDescription_many:
      "{{count}} agents connectés ; {{failed}} en échec.",
    workspaceAddedWithErrorsDescription_other:
      "{{count}} agents connectés ; {{failed}} en échec.",
    workspaceAddedTitle: "Espace de travail d’agents ajouté",
    workspaceAddedDescription_one: "{{count}} agent détecté et synchronisé.",
    workspaceAddedDescription_many:
      "{{count}} agents détectés et synchronisés.",
    workspaceAddedDescription_other:
      "{{count}} agents détectés et synchronisés.",
  },
  detachDialog: {
    removeWorktreeTitle: "Supprimer le worktree ?",
    removeWorkspaceTitle: "Supprimer l’espace de travail ?",
    removeConnectorTitle: "Supprimer le connecteur hôte ?",
    connectorDescription:
      "<name>{{name}}</name> et tous les agents qui l’utilisent seront supprimés d’OvertChat. Les fichiers et les sessions d’agents natives restent sur leurs machines.",
    linkedConnectorDescription:
      "<name>{{name}}</name> et tous les agents qui l’utilisent seront supprimés d’OvertChat, et le connecteur hôte sera désinstallé de la machine. Les fichiers et les sessions d’agents natives y restent.",
    workspaceDescription:
      "<name>{{name}}</name> et ses chats d’agents seront supprimés d’OvertChat. Les fichiers et les sessions d’agents natives restent sur l’hôte.",
  },
  dialog: {
    description:
      "Choisissez un répertoire de projet. Les agents disponibles et leurs chats sont détectés automatiquement.",
    machineTitle: "Machine",
    machineDescription: "Emplacement du projet",
    machineGroupLabel: "Machine de l’espace de travail",
    settingUpTitle: "Configuration de {{name}}",
    settingUpDescription:
      "Installation du connecteur hôte sur {{name}} via SSH, pour que les agents s’exécutent sur la machine elle-même avec les comptes et les outils de votre propre session. Cela peut prendre quelques minutes.",
    continueOverSsh: "Continuer via SSH",
    retrySetup: "Réessayer",
    sshConfigBack: "Configuration SSH",
    sshAliasLabel: "Alias SSH",
    useHost: "Utiliser l’hôte",
    changeHost: "Changer d’hôte",
    folderTitle: "Dossier du projet",
    folderDescription: "L’espace de travail affiché dans la barre latérale",
    agentsAutomaticTitle: "Les agents sont détectés automatiquement",
    detectingAgents: "Détection des agents compatibles…",
    agentsReady_one: "{{count}} agent sera connecté et synchronisé.",
    agentsReady_many: "{{count}} agents seront connectés et synchronisés.",
    agentsReady_other: "{{count}} agents seront connectés et synchronisés.",
    noAgentsDetected: "Aucun agent compatible détecté pour l’instant.",
    configureManually: "Configurer manuellement",
    agentLabel: "Agent",
    executableLabel: "Commande ou chemin de l’exécutable",
    useAutomaticDetection: "Utiliser la détection automatique",
    alreadyAttached:
      "Ce répertoire figure déjà dans les espaces de travail d’agents.",
    chooseFolderPrompt: "Choisir un dossier de projet",
    validation: {
      invalidSshAlias: "Saisissez un alias d’hôte SSH valide.",
      missingMachine: "Choisissez d’abord une machine.",
      missingFolder: "Choisissez un dossier de projet.",
      nonAbsolutePath: "Saisissez un chemin de répertoire absolu.",
      addFailed: "Impossible d’ajouter l’espace de travail d’agents.",
    },
  },
  directoryPicker: {
    pathLabel: "Chemin du répertoire",
    openParent: "Ouvrir le répertoire parent",
    chooseMachineFirst: "Choisissez d’abord une machine",
    loading: "Chargement du répertoire",
    chooseMachineToBrowse: "Choisissez une machine pour parcourir ses dossiers",
    noSubdirectories: "Aucun sous-répertoire",
    browseFolders: "Parcourir les dossiers",
    enterPath: "Saisir un chemin",
  },
  sshPicker: {
    empty: "Aucun alias SSH trouvé",
    refresh: "Actualiser les hôtes SSH",
    addManually: "Ajouter manuellement",
  },
  mobile: {
    common: {
      version: "Version {{version}}",
    },
    status: {
      connectorOnline: "Connecteur en ligne",
      connectorOffline: "Connecteur hors ligne",
      unavailable: "État indisponible",
      online: "En ligne",
      offline: "Hors ligne",
    },
    list: {
      refreshLabel: "Actualiser les connexions",
      connectorVersion: "Connecteur {{version}}",
      workspaceCount_one: "{{count}} espace de travail",
      workspaceCount_many: "{{count}} espaces de travail",
      workspaceCount_other: "{{count}} espaces de travail",
      workspaceCountWithVersion_one:
        "{{count}} espace de travail · {{version}}",
      workspaceCountWithVersion_many:
        "{{count}} espaces de travail · {{version}}",
      workspaceCountWithVersion_other:
        "{{count}} espaces de travail · {{version}}",
      noAgentsTitle: "Aucun agent connecté",
      noAgentsDetail:
        "Ajoutez un agent et un espace de travail depuis la configuration web.",
      emptyTitle: "Connectez votre ordinateur",
      emptyDetail:
        "Appairez un connecteur hôte pour utiliser les agents de programmation installés sur votre ordinateur.",
    },
    setup: {
      title: "Configuration",
      creatingCommand: "Création de la commande…",
      pairComputer: "Appairer un ordinateur",
      pairComputerDetail:
        "Créez une commande à exécuter sur l’ordinateur que vous souhaitez connecter.",
      installConnector: "Installer le connecteur sur {{name}}",
      installConnectorDetail:
        "Les agents s’exécutent ensuite sur la machine elle-même, avec les comptes auxquels vous y êtes connecté. Ses espaces de travail et ses chats sont conservés.",
      installing: "Installation sur {{name}}…",
      installingDetail:
        "Cela peut prendre quelques minutes. Vous pouvez quitter cet écran.",
      manageOnWebTitle: "Gérer les agents et les espaces de travail",
      manageOnWebDetail:
        "Ajoutez ou supprimez des connexions et configurez SSH dans votre navigateur.",
    },
    update: {
      title: "Mettre à jour le connecteur hôte vers la version {{version}}",
      detail:
        "Les agents en cours d’exécution sur la machine sont interrompus.",
      updatingDetail:
        "Le connecteur redémarre une fois la mise à jour terminée.",
      confirmMessage:
        "Le connecteur hôte de {{name}} est mis à jour vers la version {{version}}, puis redémarré. Les agents qui s’y exécutent sont interrompus.",
    },
    pairing: {
      title: "Commande d’appairage",
      description:
        "Exécutez cette commande sur votre ordinateur. Expire {{time}}.",
      machineDescription:
        "Exécutez cette commande sur {{name}} (Linux ou macOS) pour y installer son connecteur. Expire {{time}}.",
      copy: "Copier la commande d’appairage",
      copied: "Commande copiée",
    },
    detail: {
      title: "Connexion",
      notFound: "Cette connexion n’existe plus.",
      versionNotDetected: "Version non détectée",
      sshHost: "SSH · {{host}}",
      runsOnComputer: "S’exécute sur l’ordinateur connecté",
      offlineHint:
        "Mettez le connecteur hôte en ligne avant de tester cet agent.",
      lastVerified: "Dernière vérification",
      notTestedYet: "Pas encore testé",
      testing: "Test de la connexion…",
      testHealthy: "Connexion à {{name}} opérationnelle",
      workspacesDescription:
        "Dossiers dans lesquels cet agent peut travailler.",
      noWorkspacesTitle: "Aucun espace de travail pour l’instant",
      noWorkspacesDetail:
        "Ajoutez un espace de travail depuis les paramètres web pour commencer à utiliser cet agent.",
      manageOnWebTitle: "Gérer sur le web",
      manageOnWebDetail:
        "Modifiez les espaces de travail ou la configuration SSH, ou supprimez cette connexion.",
      testConnection: "Tester la connexion",
      workspacesTitle: "Espaces de travail",
    },
  },
  hosts: {
    sshHost: "Hôte SSH",
    thisServer: "Ce serveur",
  },
};
