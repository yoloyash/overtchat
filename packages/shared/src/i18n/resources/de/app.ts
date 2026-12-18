export const app = {
  ui: {
    errorNotice: {
      dismiss: "Fehler ausblenden",
      genericFallback: "Etwas ist schiefgelaufen. Bitte versuche es erneut.",
    },
    passwordInput: {
      show: "Passwort anzeigen",
      hide: "Passwort ausblenden",
    },
    toast: {
      dismiss: "Benachrichtigung ausblenden",
    },
  },
  shell: {
    navigation: "Navigation",
    beta: "Beta",
    avatarLabel: "Avatar von {{name}}",
  },
  error: {
    title: "OvertChat konnte nicht geladen werden",
    description:
      "Prüfe deine Verbindung und ob der Server läuft, und versuche es dann erneut.",
    server: "Server: {{origin}}",
    changeServer: "Server wechseln",
    changingServer: "Server wird gewechselt…",
    changeServerError:
      "Server konnte nicht gewechselt werden. Versuche es erneut oder starte die App neu.",
    details: "Fehlerdetails",
  },
  notFound: {
    title: "Seite nicht gefunden",
    backToChats: "Zurück zu den Chats",
  },
  pending: {
    loadingSettings: "Einstellungen werden geladen…",
    activityMetrics: {
      chatTokens: "Chat-Token",
      responses: "Antworten",
      activePeople: "Aktive Personen",
    },
  },
  pages: {
    agents: {
      title: "Agenten",
      emptyTitle: "Starte einen Agenten in einem Ordner",
      emptyDescription:
        "Füge einen Ordner auf diesem Server oder über SSH hinzu und wähle dann, welcher Coding-Agent darin arbeitet.",
      addWorkspace: "Arbeitsbereich hinzufügen",
    },
    library: {
      title: "Bibliothek",
      description:
        "Dateien aus deinen gespeicherten Chats. Verwende sie mit „Aus Bibliothek hinzufügen“ in jedem Chat erneut.",
    },
    activity: {
      title: "Aktivität",
    },
    settings: {
      title: "Einstellungen",
      close: "Einstellungen schließen",
    },
  },
  share: {
    defaultPageTitle: "Geteilter Chat · OvertChat",
    loading: "Geteilter Chat wird geladen…",
    reload: "Geteilten Chat neu laden",
    meta: "Geteilte Unterhaltung · {{date}}",
    unavailableTitle: "Geteilter Chat nicht verfügbar",
    unavailableDescription: "Dieser Link wurde entfernt oder existiert nicht.",
    loadFailed: "Der geteilte Chat konnte nicht geladen werden.",
  },
  accountMenu: {
    serverUpdateAvailable: "Server-Update verfügbar",
    profile: "Profil",
    getMobileApp: "Mobile App holen",
    administration: "Verwaltung",
    releaseNotes: "Versionshinweise",
    privacy: "Datenschutz",
    logOut: "Abmelden",
    logOutErrorTitle: "Abmelden fehlgeschlagen",
    logOutErrorFallback: "Versuche es gleich noch einmal.",
    versionTooltip: "Desktop v{{desktopVersion}}",
    versionTooltipWithServer: "Desktop v{{desktopVersion}} · Server v{{serverVersion}}",
    updateDialog: {
      descriptionCompose:
        "Server v{{version}} ist verfügbar. Wenn deine Compose-Datei das App-Image auf eine feste Version setzt, ändere den Tag auf {{version}}. Führe dann im Compose-Verzeichnis Folgendes aus und verwende bei Podman podman compose.",
      descriptionHost:
        "Server v{{version}} ist verfügbar. Führe dies auf dem OvertChat-Host aus.",
      commandLabel: "OvertChat-Update-Befehl",
      copyCommand: "Update-Befehl kopieren",
      commandCopied: "Update-Befehl kopiert",
      copyErrorTitle: "Update-Befehl konnte nicht kopiert werden",
      copyErrorFallback: "Kopiere den Befehl manuell.",
      viewReleaseNotes: "Versionshinweise anzeigen",
    },
  },
  desktopUpdate: {
    checking: "Wird geprüft…",
    available: "Desktop-App-Update verfügbar",
    downloading: "Wird heruntergeladen: {{percent}} %",
    ready: "Desktop-Update bereit",
    installing: "Neustart…",
    error: "Desktop-Update erneut versuchen",
    blocked: "Update erfordert Aufmerksamkeit",
    unsupported: "Update-Optionen anzeigen",
    check: "Nach Updates suchen",
    download: "Update herunterladen",
    downloadsLink: "Desktop-Downloads",
    unavailableTitle: "Desktop-Update nicht verfügbar",
    unavailableFallback: "Prüfe später auf eine kompatible Version.",
    failedTitle: "Desktop-App konnte nicht aktualisiert werden",
    failedFallback: "Versuche es erneut.",
    confirmTitle: "Update bereit",
    confirmDescription: "Neu starten, um v{{version}} zu installieren?",
    later: "Später",
    updateAndRestart: "Aktualisieren und neu starten",
  },
  windowControls: {
    groupLabel: "Fenstersteuerung",
    minimizeLabel: "Fenster minimieren",
    minimizeTitle: "Minimieren",
    maximizeLabel: "Fenster maximieren",
    maximizeTitle: "Maximieren",
    restoreLabel: "Fenster wiederherstellen",
    restoreTitle: "Wiederherstellen",
    closeLabel: "Fenster schließen",
    closeTitle: "Schließen",
  },
  desktopShell: {
    connecting: "Verbindung wird hergestellt…",
    connect: {
      title: "Mit deinem Server verbinden",
      description: "Gib die Adresse ein, unter der du OvertChat im Browser öffnest.",
      localRegionLabel: "Server auf diesem Computer",
      localTitle: "Auf diesem Computer",
      checkAgain: "Erneut prüfen",
      looking: "OvertChat wird gesucht…",
      noneFound:
        "Kein lokaler Server gefunden. Du kannst unten eine Adresse eingeben.",
      found: "OvertChat auf diesem Computer gefunden.",
      serverVersion: "OvertChat {{version}}",
      serverUpdateRequired: "Server-Update erforderlich",
      desktopUpdateRequired: "Desktop-Update erforderlich",
      connectAction: "Verbinden",
      addressLabel: "Serveradresse",
      continue: "Weiter",
      noServerYet: "Noch kein Server? <setup>Richte einen ein</setup>",
      errors: {
        connectFailed: "Verbindung zum Server fehlgeschlagen. Versuche es erneut.",
        addressRequired: "Gib die Adresse deines Servers ein.",
      },
    },
    reasons: {
      addressRequired: "Gib eine Serveradresse ein, zum Beispiel chat.example.com.",
      untrustedCertificate:
        "{{host}} verwendet ein Zertifikat, dem dieser Computer nicht vertraut.",
      timeout: "{{host}} hat zu lange für die Antwort gebraucht.",
      noAnswer:
        "Unter {{host}} hat nichts geantwortet. Prüfe die Adresse und ob der Server läuft.",
      notOvertchat:
        "{{host}} hat geantwortet, ist aber kein OvertChat-Server.",
      redirected:
        "{{host}} hat auf eine andere Adresse weitergeleitet. Gib die endgültige URL des Servers direkt ein.",
      serverOutdatedVersion:
        "Auf {{host}} läuft OvertChat {{version}}. Aktualisiere den Server, um die Desktop-App zu verwenden.",
      serverOutdatedUnknown:
        "Auf {{host}} läuft eine ältere OvertChat-Version. Aktualisiere den Server, um die Desktop-App zu verwenden.",
      appOutdatedVersion:
        "Auf {{host}} läuft OvertChat {{version}}. Diese Version ist neuer als die Desktop-App. Aktualisiere die App.",
      appOutdatedUnknown:
        "Auf {{host}} läuft eine OvertChat-Version, die neuer ist als die Desktop-App. Aktualisiere die App.",
    },
    problem: {
      unreachableTitle: "{{host}} ist nicht erreichbar",
      serverOutdatedTitle: "{{host}} benötigt ein Update",
      serverOutdatedVersion:
        "Auf dem Server läuft OvertChat {{version}}. Diese App unterstützt die Version nicht. Aktualisiere den Server und versuche es erneut.",
      serverOutdatedUnknown:
        "Auf dem Server läuft eine ältere OvertChat-Version, die diese App nicht unterstützt. Aktualisiere den Server und versuche es erneut.",
      appOutdatedTitle: "Diese App benötigt ein Update",
      appOutdatedVersion:
        "Auf {{host}} läuft OvertChat {{version}}. Diese App unterstützt die neuere Version noch nicht. Aktualisiere die Desktop-App.",
      appOutdatedUnknown:
        "Auf {{host}} läuft eine neuere OvertChat-Version, die diese App noch nicht unterstützt. Aktualisiere die Desktop-App.",
      checkFailed:
        "Der Server konnte nicht geprüft werden. Versuche es erneut oder ändere die Adresse.",
      checking: "Wird geprüft…",
      tryAgain: "Erneut versuchen",
      changeServer: "Server wechseln",
    },
  },
  desktopNative: {
    menu: {
      about: "Über {{name}}",
      checkForUpdates: "Nach Updates suchen…",
      settingsMac: "Einstellungen…",
      settings: "Einstellungen",
      changeServer: "Server wechseln…",
      services: "Dienste",
      hide: "{{name}} ausblenden",
      hideOthers: "Andere ausblenden",
      showAll: "Alle einblenden",
      quitNamed: "{{name}} beenden",
      quit: "Beenden",
      exit: "Beenden",
      file: "Datei",
      newChat: "Neuer Chat",
      closeWindow: "Fenster schließen",
      edit: "Bearbeiten",
      undo: "Rückgängig",
      redo: "Wiederholen",
      cut: "Ausschneiden",
      copy: "Kopieren",
      paste: "Einfügen",
      pasteAndMatchStyle: "Einfügen und Stil anpassen",
      delete: "Löschen",
      selectAll: "Alles auswählen",
      speech: "Sprachausgabe",
      startSpeaking: "Sprachausgabe starten",
      stopSpeaking: "Sprachausgabe stoppen",
      view: "Ansicht",
      toggleSidebar: "Seitenleiste ein-/ausblenden",
      search: "Suchen",
      reload: "Neu laden",
      forceReload: "Neu laden erzwingen",
      toggleDevTools: "Entwicklerwerkzeuge ein-/ausblenden",
      actualSize: "Originalgröße",
      zoomIn: "Vergrößern",
      zoomOut: "Verkleinern",
      toggleFullScreen: "Vollbild ein-/ausblenden",
      go: "Gehe zu",
      back: "Zurück",
      forward: "Vorwärts",
      window: "Fenster",
      minimize: "Minimieren",
      zoom: "Zoomen",
      bringAllToFront: "Alle nach vorne bringen",
      help: "Hilfe",
      website: "OvertChat-Website",
      reportIssue: "Problem melden",
    },
    updates: {
      title: "Desktop-App-Updates",
      ready: "Desktop v{{version}} ist bereit zur Installation.",
      available: "Desktop v{{version}} ist verfügbar.",
      downloading: "Desktop v{{version}} wird im Hintergrund heruntergeladen.",
      none: "Kein kompatibles Desktop-Update verfügbar.",
      installed: "Installierte Desktop-Version: v{{version}}",
      later: "Später",
      restart: "Neu starten, um zu aktualisieren",
      download: "Update herunterladen",
      ok: "OK",
      failedTitle: "Desktop-App konnte nicht aktualisiert werden",
      failedDetail: "Versuche erneut, nach Updates zu suchen.",
      failed: "Desktop-App konnte nicht aktualisiert werden. Versuche es erneut.",
      needsNewerServer:
        "Dieses Desktop-Update benötigt einen neueren Server. Aktualisiere zuerst deinen OvertChat-Server oder bitte dessen Administrator und suche dann erneut nach Desktop-Updates.",
      serverNotSupportedYet:
        "Die neueste Desktop-Version unterstützt diesen Server noch nicht. Prüfe es erneut, sobald eine kompatible Desktop-Version verfügbar ist.",
    },
    signIn: {
      doneTitle: "Du bist angemeldet",
      doneDetail: "Du kannst diesen Tab schließen und zu OvertChat zurückkehren.",
      failedTitle: "Anmeldung wurde nicht abgeschlossen",
      failedDetail:
        "Kehre zu OvertChat zurück, um zu sehen, was passiert ist, und versuche es erneut.",
    },
    aboutTagline: "Selbst gehosteter Chat für lokale und gehostete Modelle.",
  },
  mobileAppDialog: {
    title: "OvertChat auf deinem Smartphone",
    description: "Hol dir die App oder melde dich auf deinem Smartphone an.",
    closeLabel: "Dialog für die mobile App schließen",
    tabsLabel: "Mobile App",
    getAppTab: "App holen",
    connectTab: "Smartphone verbinden",
    platformLabel: "Smartphone-Plattform",
    downloadQrLabel: "QR-Code zum Herunterladen von {{store}}",
    getItOn: "Hol es dir bei {{store}}",
    scanWithCamera: "Scanne mit der Kamera deines Smartphones.",
    serverAddress: "Serveradresse",
    copyServerAddress: "Serveradresse kopieren",
    serverAddressCopied: "Serveradresse kopiert",
    copyErrorTitle: "Adresse konnte nicht kopiert werden",
    copyErrorDescription: "Wähle die Serveradresse aus und kopiere sie manuell.",
    localOnlyHint:
      "Um OvertChat auf anderen Geräten zu verwenden, führe <code>overtchat setup</code> aus und wähle <emphasis>On my home network</emphasis>. Öffne dann die angezeigte Netzwerkadresse.",
    serverQrLabel: "QR-Code für die Serververbindung",
    scanWithApp: "Scanne mit OvertChat.",
  },
  onboarding: {
    title: "Willkommen bei OvertChat",
    description: "Ein paar schnelle Schritte, um deinen Arbeitsbereich einzurichten.",
    firstModelTitle: "Füge dein erstes Modell hinzu",
    firstModelDescription:
      "Anthropic, Google Gemini oder ein beliebiger OpenAI-kompatibler Endpunkt.",
    addModel: "Modell hinzufügen",
    addAnother: "Weiteres hinzufügen",
    inviteTitle: "Lade ein Teammitglied ein",
    inviteDescription: "Überspringe dies, wenn du OvertChat allein verwendest.",
    addUser: "Benutzer hinzufügen",
    optional: "(optional)",
    continueToChat: "Weiter zum Chat",
    skipForNow: "Vorerst überspringen",
  },
  alertsIntro: {
    blocked:
      "Dein Browser blockiert Benachrichtigungen für diese Website. Erlaube sie dort und aktiviere dann Benachrichtigungen in den Einstellungen.",
    promptWithAgents:
      "Lass dich benachrichtigen, wenn ein Agent dich braucht oder eine Antwort fertig ist.",
    prompt: "Lass dich benachrichtigen, wenn eine Antwort fertig ist.",
    enable: "Benachrichtigungen aktivieren",
    ariaLabel: "Benachrichtigungen",
  },
  modelPicker: {
    auto: "Auto",
    autoDescription: "Wählt pro Nachricht ein Modell aus Regeln und Standard",
    selectModel: "Modell auswählen",
    noModels: "Keine Modelle konfiguriert",
    triggerWithThinking: "{{label}}, Reasoning-Stufe: {{level}}",
    thinking: "Reasoning",
    reasoningLevel: {
      off: "aus",
      on: "an",
      minimal: "minimal",
      low: "niedrig",
      medium: "mittel",
      high: "hoch",
      xhigh: "sehr hoch",
      max: "maximal",
    },
    reasoningOptionDefault: "{{level}} (Standard)",
    clearDefault: "Standard zurücksetzen",
    setAsDefault: "Als Standard festlegen",
    clearDefaultTitle: "Neue Chats verwenden das erste verfügbare Modell",
    setAsDefaultTitle: "{{model}} für neue Chats verwenden",
    noMatches: "Keine Modelle entsprechen <query>{{query}}</query>.",
    defaultModelDescription: "Standardmodell für neue Chats",
    defaultBadge: "Standard",
    modelsHeading: "Modelle",
    closeModelSearch: "Modellsuche schließen",
    closeSearch: "Suche schließen",
    searchModels: "Modelle durchsuchen",
    searchPlaceholder: "Modelle durchsuchen",
    searchInputLabel: "Modelle durchsuchen",
  },
  mobile: {
    welcome: {
      tagline: "Dein Chat. Dein Endpunkt. Deine Daten.",
      getStarted: "Loslegen",
    },
    server: {
      title: "Mit einem Server verbinden",
      subtitle:
        "Gib deine Serveradresse ein oder scanne sie aus der Web-App.",
      urlLabel: "Server-URL",
      connect: "Verbinden",
      connecting: "Verbindung wird hergestellt…",
      scanQrCode: "QR-Code scannen",
      errors: {
        emptyUrl: "Gib eine Server-URL ein.",
        invalidUrl: "Gib eine gültige HTTP- oder HTTPS-Serveradresse ein.",
        httpStatus: "Der Server hat {{status}} zurückgegeben.",
        notOvertChat: "Das sieht nicht nach einem OvertChat-Server aus.",
        unreachable:
          "Dieser Server ist nicht erreichbar. Prüfe die Adresse und deine Verbindung und versuche es erneut.",
      },
    },
    qrScanner: {
      title: "Server-QR-Code scannen",
      instructions:
        "Öffne im Web dein Kontomenü → „Mobile App holen“ → „Smartphone verbinden“.",
      footer: "Scannen, um dich zu verbinden und anzumelden.",
      checkingPermission: "Kameraberechtigung wird geprüft…",
      permissionPrompt:
        "Erlaube den Kamerazugriff, um den QR-Code deines Servers zu scannen. Du kannst auch zurückgehen und die Adresse manuell eingeben.",
      allowCamera: "Kamera erlauben",
      openSettings: "Einstellungen öffnen",
      errors: {
        checkPermission:
          "Die Kameraberechtigung konnte nicht geprüft werden. Versuche es erneut oder gib die Serveradresse manuell ein.",
        notServerAddress:
          "Dieser Code ist keine Serveradresse. Wähle im Dialog für die mobile App „Smartphone verbinden“ und scanne den dort angezeigten Code.",
        localOnly:
          "Diese Adresse funktioniert nur auf dem Server. Führe overtchat setup aus, wähle „On my home network“ und öffne dann die Netzwerkadresse, um den Code erneut zu scannen.",
        cameraMount:
          "Die Kamera konnte nicht gestartet werden. Versuche es erneut oder gib die Serveradresse manuell ein.",
        openPermissions:
          "Die Kameraberechtigungen konnten nicht geöffnet werden. Aktiviere den Kamerazugriff in deinen Geräteeinstellungen oder gib die Adresse manuell ein.",
      },
    },
    errorBoundary: {
      title: "Etwas ist schiefgelaufen",
      body:
        "Dieser Bildschirm konnte nicht angezeigt werden. Wenn es weiterhin auftritt, aktualisiere die App.",
      goBack: "Zurück",
    },
    selectionSheet: {
      closeLabel: "{{title}} schließen",
      searchPlaceholder: "Suchen",
      noMatches: "Keine passenden Optionen",
      searchLabel: "Suchen",
    },
    notifications: {
      serverUpdateRequired:
        "Aktualisiere deinen OvertChat-Server, um Benachrichtigungen zu aktivieren.",
      saveFailed:
        "Benachrichtigungseinstellungen konnten nicht auf deinem Server gespeichert werden. Versuche es erneut.",
      channels: {
        chatResponses: "Chat-Antworten",
        agentActivity: "Agentenaktivität",
        signInRequests: "Anmeldeanfragen",
      },
      permissionDisabled:
        "Benachrichtigungen sind in den Einstellungen deines Smartphones deaktiviert. Aktiviere sie dort und versuche es erneut.",
      notConfigured:
        "Dieser App-Build ist nicht für Push-Benachrichtigungen konfiguriert.",
      registerFailed:
        "Die Registrierung für Push-Benachrichtigungen ist fehlgeschlagen. Prüfe deine Verbindung und die Push-Konfiguration der App.",
      introTitle: "Erfahre, wenn es fertig ist",
      introBody:
        "Lass dich benachrichtigen, wenn deine Antwort fertig ist, wenn ein Agent dich braucht oder fertig wird oder wenn sich jemand bei deinem Konto anmeldet.",
      enableFailedTitle: "Benachrichtigungen konnten nicht aktiviert werden",
      enableFailedFallback:
        "Versuche es erneut unter Einstellungen → Benachrichtigungen.",
      updateFailed: "Benachrichtigungen konnten nicht aktualisiert werden.",
      syncFailed: "Benachrichtigungen konnten nicht synchronisiert werden.",
    },
  },
} as const;
