export const tools = {
  page: {
    title: "Werkzeuge",
    description:
      "Steuere Modellfunktionen, verbinde deine Konten und füge externe Werkzeugserver hinzu.",
  },
  builtIn: {
    title: "Integrierte Werkzeuge",
    description: "Deaktivierte Werkzeuge werden aus Chat-Anfragen entfernt.",
    webSearch: {
      title: "Websuche",
      description:
        "Erlaube unterstützten Modellen, das Web zu durchsuchen und Seiten abzurufen. Wenn du die Websuche deaktivierst, steht sie auch im Chat nicht mehr zur Verfügung.",
      toggleLabel: "Websuche aktivieren",
    },
  },
  interactiveUi: {
    title: "Interaktive Oberfläche",
    description:
      "Unterstützte Modelle stellen mit OpenUI interaktive Diagramme, Tabellen, Formulare und Karten dar. Werkzeugzugriff auf Anfrage wird empfohlen.",
    toolAccessTitle: "Werkzeugzugriff",
    toolAccessDescription:
      "Mit „Auf Anfrage“ werden die OpenUI-Anweisungen nur geladen, wenn eine Nachricht eine Oberfläche erfordert oder du sie über das Plus-Menü oder /openui anforderst. Mit „Immer verfügbar“ enthält jede Anfrage etwa 6.800 zusätzliche Token.",
    toolAccessLabel: "Werkzeugzugriff für interaktive Oberfläche",
  },
  accessChoice: {
    alwaysAvailable: "Immer verfügbar",
    onDemand: "Auf Anfrage",
  },
  connectors: {
    title: "Konnektoren",
    description:
      "Verbinde deine eigenen Konten, damit Modelle in deinen Chats damit arbeiten können. Werkzeugzugriff auf Anfrage wird empfohlen.",
    loading: "Konnektoren werden geladen…",
    loadError: "Konnektoren konnten nicht geladen werden.",
    status: {
      signInEnded: "Anmeldung beendet",
      connected: "Verbunden",
    },
    google: {
      unconfiguredAdmin:
        "Richte den Google-Zugriff für diesen Server ein, bevor sich jemand verbinden kann.",
      unconfiguredUser:
        "Auf diesem Server nicht eingerichtet. Bitte einen Administrator, den Google-Zugriff einzurichten.",
      needsReconnect:
        "Google hat den Zugriff für {{email}} beendet. Verbinde das Konto erneut, um es weiter zu verwenden.",
      signInOnce: "Melde dich einmal an, um {{services}} zu verbinden.",
      disconnecting: "Verbindung wird getrennt…",
      disconnect: "Trennen",
      changeAccess: "Zugriff ändern",
      reconnect: "Erneut verbinden",
      connect: "Verbinden",
      accessSettings: "Google-Zugriffseinstellungen",
      setUp: "Einrichten",
      disconnectedTitle: "Google getrennt",
      disconnectErrorTitle: "Google konnte nicht getrennt werden",
      disconnectErrorFallback: "Das Konto ist weiterhin verbunden.",
    },
    integrations: {
      gmail: {
        description:
          "Erlaube Modellen, deine E-Mails zu durchsuchen, zu lesen und zu organisieren sowie E-Mails zum Senden zu verfassen.",
        toolAccess:
          "Mit „Auf Anfrage“ wird der Mail-Skill nur geladen, wenn eine Nachricht Zugriff auf deine E-Mails erfordert oder du /gmail eingibst. Mit „Immer verfügbar“ enthält jede Anfrage etwa 1.100 zusätzliche Token.",
      },
      calendar: {
        description:
          "Erlaube Modellen, deinen Zeitplan zu prüfen und Termine hinzuzufügen, zu ändern oder zu löschen.",
        toolAccess:
          "Mit „Auf Anfrage“ wird der Kalender-Skill nur geladen, wenn eine Nachricht Zugriff auf deinen Kalender erfordert oder du /calendar eingibst. Mit „Immer verfügbar“ enthält jede Anfrage etwa 900 zusätzliche Token.",
      },
    },
    row: {
      notPartOfSignIn: "Nicht Teil dieser Anmeldung.",
      toolAccessLabel: "Werkzeugzugriff für {{name}}",
      sendingTitle: "Senden",
      sendingWithoutAskingDescription:
        "Ein Modell kann E-Mails ohne Nachfrage in deinem Namen senden. E-Mails, die es liest, können versuchen, es zum Senden zu verleiten.",
      sendingAskFirstDescription: "Ein Modell verfasst eine E-Mail und du sendest sie.",
      sendingLabel: "Senden für {{name}}",
      askFirst: "Erst fragen",
      withoutAsking: "Ohne Nachfrage",
      updateErrorTitle: "{{name}} konnte nicht geändert werden",
      updateErrorFallback: "Die Einstellung wurde nicht gespeichert.",
    },
    connectGoogle: {
      title: "Google verbinden",
      description: "Melde dich mit Google an und füge anschließend die Adresse aus dem Browser hier ein.",
      connectedTitle: "{{services}} verbunden",
      partialDescription:
        "{{services}} wurde auf der Google-Seite nicht erlaubt. Ändere den Zugriff, um es hinzuzufügen.",
      connectErrorFallback: "Google konnte nicht verbunden werden. Versuche es erneut.",
      chooseTitle: "Auswählen, was verbunden werden soll",
      signInTitle: "Mit Google anmelden",
      signInInstructions:
        "Erlaube den Zugriff und setze alle Kontrollkästchen, die Google anzeigt. Wenn Google meldet, dass diese App nicht verifiziert wurde, fahre trotzdem fort. Wenn der Zugriff blockiert ist, muss ein Administrator deine Google-Adresse zuerst als Testbenutzer hinzufügen.",
      startSignInError: "Die Anmeldung konnte nicht gestartet werden. Versuche es erneut.",
      chooseAtLeastOne: "Wähle mindestens ein Element zum Verbinden.",
      openSignIn: "Google-Anmeldung öffnen",
      copyAddressTitle: "Kopiere die Adresse der Seite, auf der du landest",
      copyAddressDescription:
        "Der Browser zeigt an, dass die Seite nicht erreichbar ist. Das ist bei diesem Schritt normal. Kopiere die vollständige Adresse, die mit <url>{{prefix}}</url> beginnt.",
      pasteTitle: "Hier einfügen",
      pasteLabel: "Adresse aus deinem Browser",
      startAgain: "Neu starten",
      connecting: "Verbindung wird hergestellt…",
    },
    googleAccess: {
      title: "Google-Zugriff",
      description:
        "Alle auf diesem Server melden sich über einen OAuth-Client aus deinem eigenen Google Cloud-Projekt bei Google an. Erstelle einen vom Typ Desktop-App, gib ihn hier ein und füge die Google-Adresse jeder Person zu den Testbenutzern des Projekts hinzu. <guide>Einrichtungsanleitung</guide>",
      loadError: "Google-Zugriff konnte nicht geladen werden.",
      savedTitle: "Google-Zugriff gespeichert",
      saveErrorFallback: "Google-Zugriff konnte nicht gespeichert werden.",
      removedTitle: "Google-Zugriff entfernt",
      removeErrorFallback: "Google-Zugriff konnte nicht entfernt werden.",
      confirmRemoval:
        "Google-Zugriff entfernen? Alle Google-Verbindungen auf diesem Server werden gelöscht und niemand kann sich verbinden, bis er erneut eingerichtet ist.",
      clientIdLabel: "Client-ID",
      clientIdChangeWarning:
        "Eine andere Client-ID trennt alle, bis sie sich erneut anmelden.",
      clientSecretLabel: "Client-Secret",
      clientSecretPlaceholder: "Leer lassen, um das gespeicherte Client-Secret beizubehalten",
    },
  },
  mcp: {
    available: {
      title: "MCP-Server",
      description:
        "Wähle, welche MCP-Server in deinen Chats aktiviert sind. Für einen einzelnen Chat kannst du einen Server über das Plus-Menü oder mit /mcp umschalten.",
      emptyDescription: "Bitte einen Administrator, einen Werkzeugserver zu verbinden.",
      enableErrorTitle: "MCP-Server konnte nicht aktiviert werden",
      disableErrorTitle: "MCP-Server konnte nicht deaktiviert werden",
      toggleErrorFallback: "Deine Einstellung wurde nicht geändert.",
      enableLabel: "{{name}} für meine Chats aktivieren",
      disableLabel: "{{name}} für meine Chats deaktivieren",
    },
    health: {
      check: "Prüfen",
      checkTitle: "Klicken, um die Verbindung zu prüfen",
      checking: "Wird geprüft…",
      checkingTitle: "Verbindung wird geprüft…",
      toolCount_one: "{{count}} Werkzeug",
      toolCount_other: "{{count}} Werkzeuge",
      toolsOn_one: "{{on}} von {{count}} Werkzeug aktiviert",
      toolsOn_other: "{{on}} von {{count}} Werkzeugen aktiviert",
      workingTitle_one: "Funktioniert – {{count}} Werkzeug in {{elapsedMs}} ms gefunden",
      workingTitle_other:
        "Funktioniert – {{count}} Werkzeuge in {{elapsedMs}} ms gefunden",
      down: "Nicht erreichbar",
    },
    manage: {
      title: "MCP-Server verwalten",
      description:
        "Verbinde externe Werkzeugserver und wähle, wer sie verwenden darf. Befehle laufen in der OvertChat-Serverumgebung.",
      addServer: "Server hinzufügen",
      emptyDescription:
        "Verbinde einen Server, um seine Werkzeuge in Chats verfügbar zu machen.",
      availableTo: "Verfügbar für",
      availableToLabel: "Verfügbarkeit für {{name}}",
      availability: {
        everyone: "Alle",
        admins: "Nur Administratoren",
        disabled: "Deaktiviert",
      },
      availabilityErrorTitle: "MCP-Server-Verfügbarkeit konnte nicht geändert werden",
      availabilityErrorFallback: "Der Server wurde nicht geändert.",
      deletedTitle: "MCP-Server gelöscht",
      deleteErrorFallback: "MCP-Server konnte nicht gelöscht werden",
      deleteDialogTitle: "MCP-Server löschen?",
      deleteDialogDescription:
        "<name>{{name}}</name> und seine Konfiguration werden entfernt.",
    },
    editor: {
      backToTools: "Zurück zu den Werkzeugen",
      editTitle: "MCP-Server bearbeiten",
      addTitle: "MCP-Server hinzufügen",
      documentation: "MCP-Dokumentation",
      connectionTitle: "Verbindung",
      connectionDescription:
        "Benenne diesen Server und wähle, wie OvertChat sich mit ihm verbindet.",
      nameLabel: "Name",
      namePlaceholder: "Name des MCP-Servers",
      transportTitle: "Transport",
      transportDescription:
        "Starte einen lokalen Prozess oder verbinde dich mit einem HTTP-Server.",
      localProcessTitle: "Lokaler Prozess",
      localProcessDescription:
        "Konfiguriere den Befehl und die Umgebung, mit denen dieser Server gestartet wird.",
      commandLabel: "Startbefehl",
      argumentsLabel: "Argumente",
      addArgument: "Argument hinzufügen",
      argumentValueLabel: "Argumentwert {{index}}",
      removeArgumentRow: "Argumentzeile entfernen",
      envVarsLabel: "Umgebungsvariablen",
      keyPlaceholder: "Schlüssel",
      valuePlaceholder: "Wert",
      addEnvVar: "Umgebungsvariable hinzufügen",
      removeEnvVarRow: "Zeile für Umgebungsvariablen entfernen",
      envPassthroughLabel: "Durchreichen von Umgebungsvariablen",
      addVariable: "Variable hinzufügen",
      passthroughValueLabel: "Wert der durchgereichten Umgebungsvariable {{index}}",
      removePassthroughRow:
        "Zeile für durchgereichte Umgebungsvariablen entfernen",
      workingDirectoryLabel: "Arbeitsverzeichnis",
      httpConnectionTitle: "HTTP-Verbindung",
      httpConnectionDescription:
        "Konfiguriere die Serveradresse und die optionale Authentifizierung.",
      serverUrlLabel: "Server-URL",
      httpHeadersLabel: "HTTP-Header",
      headerPlaceholder: "Header",
      addHeader: "Header hinzufügen",
      removeHttpHeaderRow: "HTTP-Header-Zeile entfernen",
      envHeadersLabel: "HTTP-Header aus Umgebungsvariablen",
      envVarPlaceholder: "Umgebungsvariable",
      addEnvHeader: "Umgebungs-Header hinzufügen",
      removeEnvHeaderRow:
        "Zeile für HTTP-Header aus Umgebungsvariablen entfernen",
      bearerTokenEnvVarLabel: "Umgebungsvariable für Bearer-Token",
      validationFallback: "Prüfe die Serverkonfiguration.",
      updatedTitle: "MCP-Server aktualisiert",
      addedTitle: "MCP-Server hinzugefügt",
      saveErrorFallback: "MCP-Server konnte nicht gespeichert werden",
      toolsTitle: "Werkzeuge",
      toolsDescription:
        "Deaktiviere die Werkzeuge, die Modelle nicht erhalten sollen. Ein deaktiviertes Werkzeug fehlt in jedem Chat, für alle.",
      toolsLoading: "Verbindung zum Server wird hergestellt, um seine Werkzeuge aufzulisten…",
      toolsLoadError: "Die Werkzeuge dieses Servers konnten nicht aufgelistet werden: {{error}}",
      toolsRetry: "Erneut versuchen",
      toolsEmpty: "Dieser Server hat keine Werkzeuge.",
      toolSwitchLabel: "{{name}} für Modelle bereitstellen",
    },
    emptyTitle: "Keine MCP-Server verfügbar",
    loadError: "MCP-Server konnten nicht geladen werden.",
    loading: "MCP-Server werden geladen…",
  },
  mobile: {
    webSearchDetail:
      "Erlaube unterstützten Modellen, das Web zu durchsuchen und Seiten abzurufen.",
    interactiveUiDescription:
      "Unterstützte Modelle stellen mit OpenUI interaktive Diagramme, Tabellen, Formulare und Karten dar. Werkzeugzugriff auf Anfrage wird empfohlen. Auf diesem Gerät gespeichert.",
    interactiveUiToolAccessDetail:
      "Mit „Auf Anfrage“ werden die OpenUI-Anweisungen nur geladen, wenn eine Nachricht eine Oberfläche erfordert oder du sie über das Plus-Menü anforderst. Mit „Immer verfügbar“ enthält jede Anfrage etwa 6.800 zusätzliche Token.",
    connectedToolsTitle: "Verbundene Werkzeuge",
    connectedToolsDescription:
      "Wähle, welche MCP-Server in deinen Chats aktiviert sind. Für einen einzelnen Chat kannst du einen Server unter „Zum Chat hinzufügen“ umschalten.",
    manageMcpDetail:
      "Füge Werkzeugserver in deinem Browser hinzu oder konfiguriere sie.",
    emptyTitle: "Keine verbundenen Werkzeuge",
    emptyDetail: "Ein Administrator kann Werkzeugserver im Web hinzufügen.",
    savedOnDevice: "Auf diesem Gerät gespeichert.",
    administrationTitle: "Verwaltung",
  },
} as const;
