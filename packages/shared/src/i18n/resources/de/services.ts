export const services = {
  page: {
    title: "Dienste",
    description:
      "Verwalte Such- und Sprachdienste für diesen Server. Lokale Dienste werden mit overtchat setup installiert.",
    loading: "Dienste werden geladen…",
    loadError: "Serverdienste konnten nicht geladen werden.",
  },
  capabilities: {
    search: {
      title: "Websuche",
      description: "Wähle, welchen Anbieter OvertChat zuerst abfragt.",
      providerLabel: "Websuche-Anbieter",
      updatedTitle: "Websuche aktualisiert",
      updateErrorTitle: "Websuche konnte nicht aktualisiert werden",
      providers: {
        bundled: "Mitgeliefertes SearXNG",
        brave: "Brave Search API",
        keenable: "Keenable Search API",
        searxng: "Vorhandenes SearXNG",
        disabled: "Deaktiviert",
      },
    },
    tts: {
      title: "Sprachausgabe",
      description: "Wähle den Anbieter, den alle auf diesem Server verwenden.",
      providerLabel: "Anbieter für Sprachausgabe",
      updatedTitle: "Sprachausgabe aktualisiert",
      updateErrorTitle: "Sprachausgabe konnte nicht aktualisiert werden",
      providers: {
        bundled: "Mitgeliefertes Kokoro",
        "openai-compatible": "OpenAI-kompatible API",
        disabled: "Deaktiviert",
      },
    },
    stt: {
      title: "Spracherkennung",
      description: "Wähle den Anbieter, den alle auf diesem Server verwenden.",
      providerLabel: "Anbieter für Spracherkennung",
      updatedTitle: "Spracherkennung aktualisiert",
      updateErrorTitle: "Spracherkennung konnte nicht aktualisiert werden",
      providers: {
        bundled: "Mitgeliefertes Parakeet",
        "openai-compatible": "OpenAI-kompatible API",
        disabled: "Deaktiviert",
      },
    },
  },
  fields: {
    providerTitle: "Anbieter",
    bundledMissingDescription:
      "{{provider}} ist auf diesem Server nicht installiert. Führe aus: overtchat setup",
    providerOptionNotInstalled: "{{provider}} – Nicht installiert",
    apiBaseUrlTitle: "API-Basis-URL",
    apiKeyTitle: "API-Schlüssel",
    apiKeyConfiguredDescription:
      "Ein Schlüssel ist konfiguriert. Lass dieses Feld leer, um ihn beizubehalten.",
    keenableKeyConfiguredDescription:
      "Ein Schlüssel ist hinterlegt. Lass das Feld leer, um ihn beizubehalten. Nach der standardmäßigen Datenrichtlinie von Keenable werden Suchanfragen, Ergebnisse, Server-IP-Adresse und User-Agent mit und ohne Schlüssel protokolliert. Eine feste Aufbewahrungsfrist gibt es nicht.",
    keenableKeyOptionalDescription:
      "Optional. Ohne einen Schlüssel mit dem Präfix keen_ nutzt OvertChat den Keenable-Endpunkt ohne Schlüssel. Dort ist die Anzahl der Anfragen begrenzt. Nach der standardmäßigen Datenrichtlinie von Keenable werden Suchanfragen, Ergebnisse, Server-IP-Adresse und User-Agent mit und ohne Schlüssel protokolliert. Eine feste Aufbewahrungsfrist gibt es nicht.",
    searchOrderTitle: "Suchreihenfolge",
    searchOrderDescription:
      "Wenn der bevorzugte Suchanbieter ausfällt, weicht OvertChat auf kostenlose Suchanbieter aus.",
    modelTitle: "Modell",
    defaultVoiceTitle: "Standardstimme",
  },
  actions: {
    testing: "Wird getestet…",
    testConnection: "Verbindung testen",
  },
  errors: {
    updateUnchanged: "Der Anbieter wurde nicht geändert.",
    connectFailed: "Verbindung zum Anbieter konnte nicht hergestellt werden.",
    loadCapabilitiesFailed: "Serverfunktionen konnten nicht geladen werden.",
    serviceRequestFailed: "Dienstanfrage konnte nicht abgeschlossen werden.",
  },
  voice: {
    title: "Sprachunterhaltungen",
    description:
      "Live-Unterhaltungen mit Unterbrechungsmöglichkeit über die oben genannten Sprachdienste und das ausgewählte Chat-Modell.",
    statusTitle: "Status",
    configuredLabel: "Konfiguriert",
    configuredDescription:
      "Sprachunterhaltungen sind auf diesem Server verfügbar.",
    notInstalledLabel: "Nicht installiert",
    notInstalledDescription:
      "Führe overtchat setup aus und aktiviere Sprachunterhaltungen.",
    needsSttLabel: "Spracherkennung erforderlich",
    needsSttDescription: "Wähle oben einen Anbieter für Spracherkennung aus.",
    needsTtsLabel: "Sprachausgabe erforderlich",
    needsTtsDescription: "Wähle oben einen Anbieter für Sprachausgabe aus.",
    incompleteSetupLabel: "Unvollständige Einrichtung",
    incompleteSetupDescription:
      "Führe overtchat setup aus, um die Konfiguration für Sprachunterhaltungen zu reparieren.",
  },
  mobile: {
    list: {
      sectionTitle: "Serverdienste",
      sectionDescription: "Diese Anbieter werden von allen auf diesem Server verwendet.",
    },
    status: {
      needsSetup: "Einrichtung erforderlich",
      unavailable: "Nicht verfügbar",
      disabled: "Deaktiviert",
    },
    voice: {
      rowTitle: "Sprachunterhaltungen",
      readyDetail: "Bereit für Sprachunterhaltungen.",
      unavailableDetail:
        "Sprachunterhaltungen müssen installiert und die Sprachdienste eingerichtet sein. Führe overtchat setup auf dem Host aus, um die Funktion einzurichten oder zu reparieren.",
    },
    detail: {
      fallbackTitle: "Dienst",
      notFound: "Dienst nicht gefunden.",
      providerDescription: "Änderungen betreffen alle auf diesem Server.",
      notInstalledDetail:
        "Führe overtchat setup auf dem Server aus, um diesen Dienst zu installieren.",
      apiKeySavedHint:
        "Ein Schlüssel ist gespeichert. Leer lassen, um ihn beizubehalten.",
      apiKeyEmptyHint: "Gib deinen Anbieterschlüssel ein.",
      searchFallbackNote:
        "Wenn der bevorzugte Suchanbieter ausfällt, weicht OvertChat auf kostenlose Suchanbieter aus.",
      save: "Dienst speichern",
      saved: "Dienst gespeichert",
    },
  },
} as const;
