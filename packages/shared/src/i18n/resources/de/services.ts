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
      description: "Wähle den ersten Anbieter, den OvertChat versucht.",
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
      title: "Text-zu-Sprache",
      description: "Wähle den Anbieter, den alle auf diesem Server verwenden.",
      providerLabel: "Text-zu-Sprache-Anbieter",
      updatedTitle: "Text-zu-Sprache aktualisiert",
      updateErrorTitle: "Text-zu-Sprache konnte nicht aktualisiert werden",
      providers: {
        bundled: "Mitgeliefertes Kokoro",
        "openai-compatible": "OpenAI-kompatible API",
        disabled: "Deaktiviert",
      },
    },
    stt: {
      title: "Sprache-zu-Text",
      description: "Wähle den Anbieter, den alle auf diesem Server verwenden.",
      providerLabel: "Sprache-zu-Text-Anbieter",
      updatedTitle: "Sprache-zu-Text aktualisiert",
      updateErrorTitle: "Sprache-zu-Text konnte nicht aktualisiert werden",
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
      "Ein Schlüssel ist konfiguriert. Lass dieses Feld leer, um ihn beizubehalten. Gemäß ihrer standardmäßigen Datenrichtlinie protokolliert Keenable Abfrage, Ergebnisse, Server-IP und User-Agent, mit oder ohne Schlüssel, und legt keinen festen Aufbewahrungszeitraum fest.",
    keenableKeyOptionalDescription:
      "Optional. Ohne einen keen_-Schlüssel verwendet OvertChat den schlüssellosen Endpunkt von Keenable, der einer Ratenbegrenzung unterliegt. Gemäß ihrer standardmäßigen Datenrichtlinie protokolliert Keenable Abfrage, Ergebnisse, Server-IP und User-Agent, mit oder ohne Schlüssel, und legt keinen festen Aufbewahrungszeitraum fest.",
    searchOrderTitle: "Suchreihenfolge",
    searchOrderDescription:
      "Wenn dein primärer Anbieter fehlschlägt, versucht OvertChat kostenlose Suchanbieter.",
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
    title: "Echtzeit-Sprache",
    description:
      "Live-Unterhaltungen mit Unterbrechungsmöglichkeit über die oben genannten Sprachdienste und das ausgewählte Chat-Modell.",
    statusTitle: "Status",
    configuredLabel: "Konfiguriert",
    configuredDescription:
      "Echtzeit-Sprachunterhaltungen sind auf diesem Server verfügbar.",
    notInstalledLabel: "Nicht installiert",
    notInstalledDescription:
      "Führe overtchat setup aus und aktiviere Echtzeit-Sprachunterhaltungen.",
    needsSttLabel: "Benötigt Sprache-zu-Text",
    needsSttDescription: "Wähle oben einen Sprache-zu-Text-Anbieter.",
    needsTtsLabel: "Benötigt Text-zu-Sprache",
    needsTtsDescription: "Wähle oben einen Text-zu-Sprache-Anbieter.",
    incompleteSetupLabel: "Unvollständige Einrichtung",
    incompleteSetupDescription:
      "Führe overtchat setup aus, um die Echtzeit-Sprachkonfiguration zu reparieren.",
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
      readyDetail: "Bereit für Live-Sprachunterhaltungen.",
      unavailableDetail:
        "Erfordert installierte Echtzeit-Sprache und konfigurierte Sprachdienste. Führe overtchat setup auf dem Host aus, um sie zu installieren oder zu reparieren.",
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
        "Wenn der primäre Suchanbieter fehlschlägt, versucht OvertChat kostenlose Suchanbieter.",
      save: "Dienst speichern",
      saved: "Dienst gespeichert",
    },
  },
} as const;
