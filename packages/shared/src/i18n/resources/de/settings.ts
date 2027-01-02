export const settings = {
  general: {
    title: "Allgemein",
    description: "Einstellungen, die für diesen Browser gespeichert werden.",
    messages: {
      title: "Nachrichten",
      description: "Wähle, welche Details in deinen Unterhaltungen erscheinen.",
      expandActivity: {
        title: "Reasoning und Werkzeugaufrufe ausklappen",
        description: "Zeige bei jeder Antwort automatisch das Reasoning und die Werkzeugaufrufe an.",
      },
      messageStats: {
        title: "Nachrichtenstatistik",
        description:
          "Zeige Token-Zahlen und Geschwindigkeit bei Assistenten-Nachrichten an.",
        toggle: "Nachrichtenstatistik anzeigen",
      },
      contextMeter: {
        title: "Kontextanzeige",
        description: "Zeige die Auslastung des Kontextfensters in der Chat-Kopfzeile an.",
        toggle: "Kontextanzeige anzeigen",
      },
      sessionCost: {
        title: "Sitzungskosten",
        description: "Zeige die Sitzungskosten in der Chat-Kopfzeile an.",
        toggle: "Sitzungskosten anzeigen",
      },
      thinkingStyle: {
        title: "Denk-Stil",
        description: "Wähle, wie sich die Statuszeile bewegt, während eine Antwort nachdenkt oder Werkzeuge nutzt.",
        options: {
          plain: "Schlicht",
          words: "Wortspiel",
          blob: "Blob",
          decode: "Entschlüsseln",
        },
      },
    },
  },
  appearance: {
    title: "Darstellung",
    description: "Passe das Design, die Schrift und die Sprache von OvertChat an.",
    display: {
      title: "Anzeige",
      description: "Auf diesem Gerät gespeichert.",
    },
    theme: {
      title: "Design",
      description: "Verwende ein festes Design oder folge der Systemeinstellung.",
      light: "Hell",
      dark: "Dunkel",
      system: "System",
    },
    accent: {
      title: "Akzentfarbe",
      description: "Wähle eine Akzentfarbe für dieses Gerät. Die Standardfarbe ist Oliv.",
    },
    font: {
      title: "Schriftart der Oberfläche",
      description: "Wähle die Schriftart, die in der gesamten App verwendet wird.",
      system: "System",
    },
    language: {
      title: "Sprache",
      description: "Wähle die Sprache der Oberfläche auf diesem Gerät.",
      system: "System",
    },
  },
  alerts: {
    title: "Benachrichtigungen",
    description:
      "Wenn eine Chat-Antwort im Hintergrund fertig ist. Nur auf diesem Gerät und nur, solange OvertChat geöffnet ist.",
    descriptionWithAgents:
      "Du erhältst einen Hinweis, wenn im Hintergrund eine Chat-Antwort fertig ist oder ein Agent deine Eingabe braucht, fertig ist oder einen Fehler meldet. Der Hinweis erscheint auf diesem Gerät, solange OvertChat geöffnet ist. Andernfalls erhältst du ihn auf deinem Smartphone.",
    sound: {
      title: "Ton abspielen",
      description: "Ein kurzer Ton, wenn eine Antwort fertig ist.",
      descriptionWithAgents:
        "Ein kurzer Ton: aufsteigend, wenn ein Agent deine Eingabe braucht, und absteigend, wenn ein Agent oder eine Antwort fertig ist.",
    },
    system: {
      title: "Systembenachrichtigungen",
      description: "Werden angezeigt, während das Fenster im Hintergrund ist.",
      descriptionWithAgents:
        "Werden angezeigt, während das Fenster im Hintergrund ist. Im Vordergrund erscheinen Agentenhinweise stattdessen in der Ecke.",
      unsupported:
        "Systembenachrichtigungen benötigen einen unterstützten Browser über HTTPS oder die Desktop-App.",
      blocked:
        "Erlaube Benachrichtigungen für diese Website in deinem Browser oder in den Systemeinstellungen und aktiviere dies dann erneut.",
    },
  },
  nav: {
    ariaLabel: "Einstellungen",
    pageSelectLabel: "Einstellungsseite",
    groups: {
      preferences: "Voreinstellungen",
      account: "Konto",
      administration: "Verwaltung",
    },
    items: {
      general: "Allgemein",
      personalization: "Personalisierung",
      tools: "Werkzeuge",
      profile: "Profil",
      security: "Sicherheit",
      data: "Daten",
      models: "Modelle",
      services: "Dienste",
      agents: "Agenten",
      users: "Benutzer",
    },
  },
  pairs: {
    keyLabel: "{{label}}-Schlüssel {{index}}",
    valueLabel: "{{label}}-Wert {{index}}",
  },
  mobile: {
    common: {
      openInBrowser: "Im Browser öffnen",
    },
    unsaved: {
      title: "Änderungen verwerfen?",
      message: "Deine Änderungen wurden nicht gespeichert.",
      keepEditing: "Weiter bearbeiten",
      discard: "Verwerfen",
    },
    errors: {
      requestFailed: "Die Anfrage konnte nicht abgeschlossen werden.",
      openBrowserFailed: "Browser konnte nicht geöffnet werden",
      adminRequired: "Administratorzugriff ist erforderlich.",
      settingUnavailable:
        "Diese Einstellung ist nicht verfügbar. Prüfe deine Serverversion.",
      serviceNotInstalled:
        "Dieser Dienst ist nicht installiert. Führe overtchat setup auf dem Server aus.",
    },
    index: {
      yourProfile: "Dein Profil",
      chatAndTools: "Chat & Werkzeuge",
      notifications: "Benachrichtigungen",
      dataAndBackups: "Daten & Backups",
      adminDescription: "Änderungen hier betreffen alle auf diesem Server.",
      agentConnections: "Agentenverbindungen",
      appGroup: "App",
      server: "Server",
      about: "Über OvertChat",
      signOutFailed: "Abmelden fehlgeschlagen.",
    },
    about: {
      appVersion: "App-Version",
      unknown: "Unbekannt",
      build: "Build",
      development: "Entwicklung",
      serverVersion: "Serverversion",
      rate: "OvertChat bewerten",
    },
    server: {
      connectedServer: "Verbundener Server",
      address: "Adresse",
      openInBrowser: "Server im Browser öffnen",
      changeDescription: "Beim Wechsel des Servers wirst du auf diesem Gerät abgemeldet.",
      confirmTitle: "Server wechseln?",
      confirmMessage:
        "Du wirst auf diesem Gerät abgemeldet, bevor du einen anderen Server auswählst.",
      changeServer: "Server wechseln",
    },
    chat: {
      messagesDescription: "Anzeigeeinstellungen für dieses Gerät.",
      expandActivityDetail:
        "Zeige bei jeder Antwort automatisch das Reasoning und die Werkzeugaufrufe an.",
      messageStatsDetail:
        "Datum und Uhrzeit, Token-Zahlen und Generierungsgeschwindigkeit unter Antworten.",
      contextMeterDetail: "Ring für das Kontextfenster in der Chat-Kopfzeile.",
      sessionCostDetail:
        "Erfasste Kosten in den Nutzungsdetails, sofern Preise verfügbar sind.",
      thinkingStyleDetail: "Wie sich die Statuszeile bewegt, während eine Antwort nachdenkt oder Werkzeuge nutzt.",
    },
    notifications: {
      responsesTitle: "Antworten",
      responsesDescription: "Für dieses Gerät und Konto auf diesem Server.",
      chatResponsesTitle: "Chat-Antworten",
      chatResponsesDetail: "Wenn eine gespeicherte Chat-Antwort fertig ist.",
      agentActivityTitle: "Agentenaktivität",
      agentActivityDetail:
        "Wenn ein Agent eine Genehmigung oder Antwort braucht, fertig wird oder fehlschlägt.",
      signInRequestsTitle: "Anmeldeanfragen",
      signInRequestsDetail:
        "Bestätige Anmeldungen bei deinem Konto auf diesem Smartphone, statt einen Code einzugeben.",
      privacyTitle: "Datenschutz",
      showPreviewsTitle: "Vorschauen anzeigen",
      showPreviewsDetail:
        "Chat-Titel und -Text, Agentensitzungsnamen, was Agenten fragen oder antworten sowie den Browser oder die App, die sich anmeldet, einbeziehen. Vorschauen laufen über Expo und Apple oder Google und können auf deinem Sperrbildschirm erscheinen.",
      phoneSettingsTitle: "Benachrichtigungseinstellungen des Smartphones",
      phoneSettingsDetail: "Berechtigung, Töne und Sichtbarkeit auf dem Sperrbildschirm",
      securityTitle: "Sicherheit",
    },
    appearance: {
      searchFont: "Schriftart suchen",
      searchLanguage: "Sprache suchen",
    },
  },
} as const;
