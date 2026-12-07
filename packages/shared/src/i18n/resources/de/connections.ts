export const connections = {
  page: {
    title: "Agenten",
    description:
      "Führe Coding-Agenten in Projektordnern auf diesem Server, auf deinen anderen Computern oder über SSH aus.",
    supportedAgentsLabel: "Unterstützte Agenten: {{providers}}.",
    addWorkspace: "Arbeitsbereich hinzufügen",
  },
  host: {
    title: "Agenten-Host",
    statusOnline: "{{name}} · Online",
    statusOffline: "{{name}} · Offline",
    notSetUp: "Nicht eingerichtet",
    loadError: "Host-Connector-Status konnte nicht geladen werden.",
    subtitle: "Lokale Agenten und SSH · Host-Connector",
    subtitleWithVersion: "Lokale Agenten und SSH · Host-Connector {{version}}",
    pairAgain: "Erneut koppeln",
    removeConnector: "Host-Connector entfernen",
    uninstalledTitle: "OvertChat-Host",
    uninstalledDescription:
      "Nicht installiert. Führe overtchat setup auf diesem Server aus oder kopple einen Connector auf einem anderen Computer.",
    pairConnector: "Connector koppeln",
    pairingErrorFallback: "Kopplungscode konnte nicht erstellt werden.",
    upgradeAvailable: "Host-Connector {{version}} ist verfügbar",
    upgradeDescription:
      "Führe dies auf dem Connector-Host aus. Es aktualisiert die Binärdatei und startet den Dienst neu, ohne die bestehende Kopplung oder Einstellungen zu ändern.",
    upgradeCommandLabel: "Upgrade-Befehl für den Host-Connector",
    copyUpgradeCommand: "Upgrade-Befehl des Connectors kopieren",
    update: "Aktualisieren",
    updating: "Wird aktualisiert…",
    updateFailedManual:
      "Du kannst das Update auch in einem Terminal auf {{name}} ausführen:",
    updateDialogTitle: "{{name}} aktualisieren?",
    updateDialogDescription:
      "Der Host-Connector auf <name>{{name}}</name> wird auf Version {{version}} aktualisiert und neu gestartet. Laufende Agenten werden dabei unterbrochen.",
    updateErrorFallback: "Das Update konnte nicht gestartet werden.",
    installTitle: "Host-Connector installieren",
    installDescription:
      "Führe diesen Befehl in einem Terminal auf dem Computer mit deinen Coding-Agenten und Projekten aus. Es kann ein anderer Computer als der Server sein.",
    installCommandLabel: "Installationsbefehl für den Host-Connector",
    copyInstallCommand: "Connector-Befehl kopieren",
    waitingForConnection: "Warten auf Verbindung…",
    infoLabel: "Über den Host-Connector",
    infoTitle: "Host-Connector",
    infoDescription:
      "Ermöglicht OvertChat die Nutzung der Agenten-Binärdateien, Projekte und SSH-Hosts auf dem Computer, auf dem er läuft: diesem Server oder deinem eigenen Computer. Er baut nur ausgehende Verbindungen zu OvertChat auf.",
    viewInstallerSource: "Installationsquelle anzeigen",
  },
  machines: {
    title: "Computer",
    summary_one: "{{count}} Computer · {{online}} online",
    summary_other: "{{count}} Computer · {{online}} online",
    managed: "Von overtchat setup eingerichtet",
    overSsh: "Über SSH von {{name}}",
    windowsUnsupported: "Der Host-Connector ist unter Windows noch nicht verfügbar",
    addMachine: "Computer hinzufügen",
    installConnector: "Connector installieren",
    addWorkspaceOn: "Arbeitsbereich auf {{name}} hinzufügen",
    pairAgainDescription:
      "Führe diesen Befehl in einem Terminal auf {{name}} aus, um die Verbindung erneut herzustellen. Arbeitsbereiche und Chats bleiben erhalten.",
    installOnMachineTitle: "Host-Connector auf {{name}} installieren",
    installOnMachineDescription:
      "Führe diesen Befehl in einem Terminal auf {{name}} (Linux oder macOS) aus. Agenten laufen dann direkt auf dem Computer statt über SSH, mit den Anmeldungen und Werkzeugen deiner eigenen Sitzung. Arbeitsbereiche und Chats bleiben erhalten; alles, was dort noch über SSH läuft, wird gestoppt.",
    connected: "{{name}} verbunden",
    installingTitle: "Host-Connector wird auf {{name}} installiert",
    installingDescription:
      "Das Installationsprogramm läuft auf {{name}} über SSH. Das kann einige Minuten dauern. Du kannst diese Seite verlassen. Agenten laufen danach direkt auf dem Computer, mit den Anmeldungen und Werkzeugen deiner eigenen Sitzung. Arbeitsbereiche und Chats bleiben erhalten; alles, was dort noch über SSH läuft, wird gestoppt.",
    installing: "Wird installiert…",
    installFailedManual:
      "Du kannst den Installationsbefehl auch in einem Terminal auf {{name}} (Linux oder macOS) ausführen:",
    linkedThrough: "Über {{name}} per SSH",
    linkConnecting: "Verbindung über {{name}} wird hergestellt…",
    linkDown:
      "{{via}} kann {{name}} nicht per SSH erreichen und versucht es weiter.",
  },
  workspaces: {
    title: "Agenten-Arbeitsbereiche",
    available_one: "{{count}} Arbeitsbereich verfügbar",
    available_other: "{{count}} Arbeitsbereiche verfügbar",
    loadError: "Agenten konnten nicht geladen werden.",
    empty: "Keine Agenten-Arbeitsbereiche hinzugefügt",
    agentCount_one: "{{count}} Agent",
    agentCount_other: "{{count}} Agenten",
    sessionCount_one: "{{count}} Sitzung",
    sessionCount_other: "{{count}} Sitzungen",
    removeWorkspace: "Arbeitsbereich entfernen",
    removeWorkspaceLabel: "Arbeitsbereich {{name}} entfernen",
    notTested: "Nicht getestet",
    testAgent: "Agent testen",
    testAgentLabel: "{{provider}} in {{workspace}} testen",
  },
  toast: {
    testSuccessTitle: "Verbindung fehlerfrei",
    testSuccessDescription_one: "{{provider}} {{version}} · {{count}} Modell",
    testSuccessDescription_other: "{{provider}} {{version}} · {{count}} Modelle",
    testErrorTitle: "Verbindungstest fehlgeschlagen",
    testErrorFallback: "Der Verbindungstest ist fehlgeschlagen.",
    connectorRemoved: "Host-Connector entfernt",
    workspaceRemoved: "Arbeitsbereich entfernt",
    detachErrorFallback: "Das Element konnte nicht getrennt werden.",
    workspaceAddedWithErrorsTitle:
      "Arbeitsbereich mit einigen Agentenfehlern hinzugefügt",
    workspaceAddedWithErrorsDescription_one:
      "{{count}} Agent verbunden; {{failed}} fehlgeschlagen.",
    workspaceAddedWithErrorsDescription_other:
      "{{count}} Agenten verbunden; {{failed}} fehlgeschlagen.",
    workspaceAddedTitle: "Agenten-Arbeitsbereich hinzugefügt",
    workspaceAddedDescription_one: "{{count}} Agent erkannt und synchronisiert.",
    workspaceAddedDescription_other:
      "{{count}} Agenten erkannt und synchronisiert.",
  },
  detachDialog: {
    removeWorktreeTitle: "Worktree entfernen?",
    removeWorkspaceTitle: "Arbeitsbereich entfernen?",
    removeConnectorTitle: "Host-Connector entfernen?",
    connectorDescription:
      "<name>{{name}}</name> und jeder Agent, der ihn verwendet, werden aus OvertChat entfernt. Dateien und native Agentensitzungen bleiben auf den jeweiligen Computern.",
    linkedConnectorDescription:
      "<name>{{name}}</name> und jeder Agent, der ihn verwendet, werden aus OvertChat entfernt. Der Host-Connector wird auf dem Computer deinstalliert. Dateien und native Agentensitzungen bleiben dort.",
    workspaceDescription:
      "<name>{{name}}</name> und die zugehörigen Agenten-Chats werden aus OvertChat entfernt. Dateien und native Agentensitzungen bleiben auf dem Host.",
  },
  dialog: {
    description:
      "Wähle ein Projektverzeichnis. Verfügbare Agenten und ihre Chats werden automatisch erkannt.",
    machineTitle: "Computer",
    machineDescription: "Wo sich das Projekt befindet",
    machineGroupLabel: "Computer des Arbeitsbereichs",
    settingUpTitle: "{{name}} wird eingerichtet",
    settingUpDescription:
      "Der Host-Connector wird über SSH auf {{name}} installiert, damit Agenten direkt auf dem Computer mit den Anmeldungen und Werkzeugen deiner eigenen Sitzung laufen. Das kann einige Minuten dauern.",
    continueOverSsh: "Weiter über SSH",
    retrySetup: "Erneut versuchen",
    sshConfigBack: "SSH-Konfiguration",
    sshAliasLabel: "SSH-Alias",
    useHost: "Host verwenden",
    changeHost: "Host ändern",
    folderTitle: "Projektordner",
    folderDescription: "Der in der Seitenleiste angezeigte Arbeitsbereich",
    agentsAutomaticTitle: "Agenten werden automatisch erkannt",
    detectingAgents: "Unterstützte Agenten werden erkannt…",
    agentsReady_one: "{{count}} Agent wird verbunden und synchronisiert.",
    agentsReady_other: "{{count}} Agenten werden verbunden und synchronisiert.",
    noAgentsDetected: "Noch keine unterstützten Agenten erkannt.",
    configureManually: "Manuell konfigurieren",
    agentLabel: "Agent",
    executableLabel: "Ausführbarer Befehl oder Pfad",
    useAutomaticDetection: "Automatische Erkennung verwenden",
    alreadyAttached: "Dieses Verzeichnis ist bereits in den Agenten-Arbeitsbereichen.",
    chooseFolderPrompt: "Projektordner auswählen",
    validation: {
      invalidSshAlias: "Gib einen gültigen SSH-Host-Alias ein.",
      missingMachine: "Wähle zuerst einen Computer aus.",
      missingFolder: "Wähle einen Projektordner.",
      nonAbsolutePath: "Gib einen absoluten Verzeichnispfad ein.",
      addFailed: "Der Agenten-Arbeitsbereich konnte nicht hinzugefügt werden.",
    },
  },
  directoryPicker: {
    pathLabel: "Verzeichnispfad",
    openParent: "Übergeordnetes Verzeichnis öffnen",
    chooseMachineFirst: "Wähle zuerst einen Computer aus",
    loading: "Verzeichnis wird geladen",
    chooseMachineToBrowse: "Wähle einen Computer aus, um seine Ordner zu durchsuchen",
    noSubdirectories: "Keine Unterverzeichnisse",
    browseFolders: "Ordner durchsuchen",
    enterPath: "Pfad eingeben",
  },
  sshPicker: {
    empty: "Keine SSH-Aliase gefunden",
    refresh: "SSH-Hosts aktualisieren",
    addManually: "Manuell hinzufügen",
  },
  mobile: {
    common: {
      version: "Version {{version}}",
    },
    status: {
      connectorOnline: "Connector online",
      connectorOffline: "Connector offline",
      unavailable: "Status nicht verfügbar",
      online: "Online",
      offline: "Offline",
    },
    list: {
      refreshLabel: "Verbindungen aktualisieren",
      connectorVersion: "Connector {{version}}",
      workspaceCount_one: "{{count}} Arbeitsbereich",
      workspaceCount_other: "{{count}} Arbeitsbereiche",
      workspaceCountWithVersion_one: "{{count}} Arbeitsbereich · {{version}}",
      workspaceCountWithVersion_other: "{{count}} Arbeitsbereiche · {{version}}",
      noAgentsTitle: "Keine Agenten verbunden",
      noAgentsDetail: "Füge einen Agenten und Arbeitsbereich über die Web-Einrichtung hinzu.",
      emptyTitle: "Verbinde deinen Computer",
      emptyDetail:
        "Kopple einen Host-Connector, um die auf deinem Computer installierten Coding-Agenten zu verwenden.",
    },
    setup: {
      title: "Einrichtung",
      creatingCommand: "Befehl wird erstellt…",
      pairComputer: "Computer koppeln",
      pairComputerDetail:
        "Erstelle einen Befehl, den du auf dem Computer ausführst, den du verbinden möchtest.",
      installConnector: "Connector auf {{name}} installieren",
      installConnectorDetail:
        "Agenten laufen dann direkt auf dem Computer, mit deinen dortigen Anmeldungen. Arbeitsbereiche und Chats bleiben erhalten.",
      installing: "Wird auf {{name}} installiert…",
      installingDetail:
        "Dies kann einige Minuten dauern. Du kannst diesen Bildschirm verlassen.",
      manageOnWebTitle: "Agenten und Arbeitsbereiche verwalten",
      manageOnWebDetail:
        "Füge Verbindungen hinzu oder entferne sie und konfiguriere SSH in deinem Browser.",
    },
    update: {
      title: "Host-Connector auf {{version}} aktualisieren",
      detail: "Agenten, die auf dem Computer laufen, werden unterbrochen.",
      updatingDetail: "Der Connector startet neu, wenn er fertig ist.",
      confirmMessage:
        "Der Host-Connector auf {{name}} wird auf Version {{version}} aktualisiert und neu gestartet. Laufende Agenten werden dabei unterbrochen.",
    },
    pairing: {
      title: "Kopplungsbefehl",
      description: "Führe den Befehl auf deinem Computer aus. Gültig bis {{time}}.",
      machineDescription:
        "Führe den Befehl auf {{name}} (Linux oder macOS) aus, um den Connector zu installieren. Gültig bis {{time}}.",
      copy: "Kopplungsbefehl kopieren",
      copied: "Befehl kopiert",
    },
    detail: {
      title: "Verbindung",
      notFound: "Diese Verbindung existiert nicht mehr.",
      versionNotDetected: "Version nicht erkannt",
      sshHost: "SSH · {{host}}",
      runsOnComputer: "Läuft auf dem verbundenen Computer",
      offlineHint:
        "Bringe den Host-Connector online, bevor du diesen Agenten testest.",
      lastVerified: "Zuletzt geprüft",
      notTestedYet: "Noch nicht getestet",
      testing: "Verbindung wird getestet…",
      testHealthy: "Verbindung zu {{name}} fehlerfrei",
      workspacesDescription: "Ordner, in denen dieser Agent arbeiten kann.",
      noWorkspacesTitle: "Noch keine Arbeitsbereiche",
      noWorkspacesDetail:
        "Füge einen Arbeitsbereich über die Web-Einstellungen hinzu, um diesen Agenten zu verwenden.",
      manageOnWebTitle: "Im Web verwalten",
      manageOnWebDetail:
        "Bearbeite Arbeitsbereiche, die SSH-Einrichtung oder entferne diese Verbindung.",
      testConnection: "Verbindung testen",
      workspacesTitle: "Arbeitsbereiche",
    },
  },
  hosts: {
    sshHost: "SSH-Host",
    thisServer: "Dieser Server",
  },
} as const;
