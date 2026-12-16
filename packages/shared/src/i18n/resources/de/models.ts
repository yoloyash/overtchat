export const models = {
  page: {
    title: "Modelle",
    description:
      "Verwalte Modelle für Chats, Bilder und Hintergrundaufgaben. Es kann immer nur ein Bildmodell aktiv sein.",
    addModel: "Modell hinzufügen",
    searchPlaceholder: "Modelle durchsuchen",
    configuredCount: "{{count}} konfiguriert",
    empty: "Keine Modelle konfiguriert.",
    addFirstModel: "Füge dein erstes Modell hinzu",
    noMatches: "Keine Modelle entsprechen <query>{{query}}</query>.",
    reorderClearSearch: "Lösche die Suche, um die Modellreihenfolge zu ändern.",
    reorderHint: "Verwende die Pfeile, um die Modellreihenfolge für alle festzulegen.",
    searchLabel: "Modelle durchsuchen",
  },
  backgroundTasks: {
    title: "Hintergrundaufgaben",
    description: "Lege fest, welches Modell einfache Hintergrundaufgaben auf diesem Server übernimmt.",
    taskModelTitle: "Aufgabenmodell",
    taskModelDescription:
      "Wird zum Erzeugen von Chat-Titeln verwendet. Ein schnelles, günstiges Modell ohne Reasoning eignet sich am besten.",
    sameAsChatModel: "Wie Chat-Modell",
    notInChat: "Nicht im Chat",
  },
  routing: {
    title: "Auto-Routing",
    description:
      "Ein Chat auf Auto nutzt für jede Nachricht die passende Stufe. Manuelle Chats behalten das im Composer gewählte Modell.",
    enableTitle: "Jede Nachricht einordnen",
    enableDescription:
      "Der Router ordnet jede Nachricht ein und wählt ein Modell. Aus bleibt der Chat beim Modell aus dem Composer.",
    notReady: "Wähle {{parts}}, bevor Auto läuft.",
    decisionTitle: "Entscheidungsmodell",
    decisionDescription:
      "Ein kleines, schnelles Modell, das nur die Stufe bestimmt. Es muss Tools aufrufen können.",
    needsTools: "Dieses Modell kann keine Tools aufrufen.",
    notSet: "Nicht gesetzt",
    tiers: {
      easy: {
        title: "Einfach",
        description: "Kurze Antworten: Fakten, Übersetzungen, kleine Änderungen.",
      },
      medium: {
        title: "Mittel",
        description: "Mehrschrittige Aufgaben und Erklärungen.",
      },
      hard: {
        title: "Schwer",
        description: "Analyse, Planung und lange mehrteilige Aufgaben.",
      },
    },
    testDescription:
      "Eine Nachricht durch das Entscheidungsmodell schicken, ohne etwas zu speichern.",
    testPlaceholder: "Nachricht zum Testen",
    testAction: "Einordnen",
    testResult: "{{tier}} · {{model}} · {{latency}} ms · {{confidence}}% sicher",
    saveFailed: "Routing-Einstellungen konnten nicht gespeichert werden",
  },
  item: {
    taskBadge: "Aufgabe",
    imageBadge: "Bild",
    moveUpTitle: "Nach oben",
    moveUpLabel: "{{label}} nach oben verschieben",
    moveDownTitle: "Nach unten",
    moveDownLabel: "{{label}} nach unten verschieben",
    on: "An",
    off: "Aus",
    disableLabel: "{{label}} deaktivieren",
    enableLabel: "{{label}} aktivieren",
    editLabel: "{{label}} bearbeiten",
    duplicateLabel: "{{label}} duplizieren",
    deleteLabel: "{{label}} löschen",
  },
  deleteDialog: {
    title: "Modell löschen?",
    description:
      "<name>{{name}}</name> wird aus dem Chat entfernt. Bestehende Chats behalten ihre Nachrichten.",
    descriptionTaskModel:
      "<name>{{name}}</name> wird aus dem Chat entfernt. Bestehende Chats behalten ihre Nachrichten. Hintergrundaufgaben verwenden dann wieder das aktive Chat-Modell.",
  },
  toast: {
    reorderFailed: "Modellreihenfolge konnte nicht gespeichert werden",
    updateFailedFallback: "Modell konnte nicht aktualisiert werden",
    enableFailed: "Modell konnte nicht aktiviert werden",
    disableFailed: "Modell konnte nicht deaktiviert werden",
    deleted: "Modell gelöscht",
    deleteFailed: "Modell konnte nicht gelöscht werden",
    taskModelUpdateFailed: "Aufgabenmodell konnte nicht aktualisiert werden",
    taskModelUnchanged: "Das Aufgabenmodell wurde nicht geändert.",
    saved: "Modell gespeichert",
    created: "Modell erstellt",
    createdSeveral_one: "{{count}} Modell hinzugefügt",
    createdSeveral_other: "{{count}} Modelle hinzugefügt",
    severalNeedServerUpdate:
      "Aktualisiere den Server, um mehrere Modelle gleichzeitig hinzuzufügen.",
    saveFailed: "Modell konnte nicht gespeichert werden",
  },
  health: {
    check: "Prüfen",
    checkTitle: "Klicken, um die Verbindung zu prüfen",
    checking: "Wird geprüft…",
    checkingTitle: "Verbindung wird geprüft…",
    workingTitle: "Funktioniert – Antwort in {{elapsedMs}} ms",
    down: "Nicht erreichbar",
  },
  connectionTester: {
    connectError: "Verbindung zum Modellanbieter konnte nicht hergestellt werden.",
    testing: "Wird getestet…",
    testConnection: "Verbindung testen",
    connected: "Verbunden",
    elapsedMs: "{{elapsedMs}} ms",
    elapsedMsWithTokens: "{{elapsedMs}} ms · {{inputTokens}} Eingabe- / {{outputTokens}} Ausgabe-Token",
  },
  editor: {
    editTitle: "Modell bearbeiten",
    description: "Konfiguriere ein Modell, das alle auf diesem Server verwenden können.",
    backLabel: "Zurück zu den Modellen",
    modelTypeSection: "Modelltyp",
    typeTitle: "Typ",
    typeDescription:
      "Chat-Modelle führen Unterhaltungen. Bildmodelle erzeugen und bearbeiten Bilder über Chat-Werkzeuge.",
    typeChat: "Chat",
    typeImage: "Bild",
    connectionTitle: "Verbindung",
    connectionDescription: "Anbieter, Anmeldedaten, Modellerkennung und Konnektivität.",
    headersLabel: "Anfrage-Header",
    headersDescription:
      "Zusätzliche HTTP-Header für Gateways, die sie benötigen. <code>{{placeholder}}</code> in einem Wert wird durch die ID der Unterhaltung ersetzt.",
    headersKeyPlaceholder: "Header",
    headersValuePlaceholder: "Wert",
    headersAddLabel: "Header hinzufügen",
    removeHeaderRow: "Zeile für Anfrage-Header entfernen",
    toolCallingTitle: "Werkzeugaufrufe",
    toolCallingSupported:
      "Dieses Modell oder dieser Endpunkt meldet Werkzeugunterstützung. Teste die Verbindung, um die konfigurierte Vorlage und den Parser zu prüfen.",
    toolCallingUnsupported:
      "Dieses Modell oder dieser Endpunkt meldet keine Werkzeugunterstützung. Überschreibe dies nur, wenn die bereitgestellte Konfiguration sie hinzufügt.",
    toolCallingUnknown:
      "Erlaube Werkzeuge wie die Websuche. Eigene Server melden die Werkzeugunterstützung selten zuverlässig. Wähle „Verbindung testen“, um die Vorlage und den Parser zu prüfen.",
    toolCallingDisableLabel: "Werkzeugaufrufe deaktivieren",
    toolCallingEnableLabel: "Werkzeugaufrufe aktivieren",
    testConnectionWithTools:
      "Sende eine kurze Anfrage und prüfe Werkzeugaufrufe mit den aktuellen Verbindungseinstellungen.",
    testConnectionTextOnly:
      "Sende eine kurze Textanfrage mit den aktuellen Verbindungseinstellungen.",
    imageAvailabilityTitle: "Bildverfügbarkeit",
    imageAvailabilityDescription:
      "Es kann jeweils ein Bildmodell aktiviert sein. Wenn du dieses Modell aktivierst, wird das vorherige Bildmodell deaktiviert.",
    chatAvailabilityTitle: "Chat-Verfügbarkeit",
    chatAvailabilityDescription: "Wie dieses Modell Personen im Chat angezeigt wird.",
    displayNameTitle: "Anzeigename",
    displayNameImageDescription: "Wird in den Modelleinstellungen angezeigt.",
    displayNameChatDescription: "Wird in der Modellauswahl im Chat angezeigt.",
    displayNamePlaceholder: "Wird in der Auswahl angezeigt",
    credentialsTitle: "Anmeldedaten",
    credentialsUserDescription:
      "Jede Person kann unter „Personen“ einen eigenen Schlüssel und Endpunkt hinterlegen. Ohne eigene Angaben gilt die oben konfigurierte Verbindung.",
    credentialsSharedDescription: "Alle chatten mit der obigen Verbindung.",
    credentialsShared: "Gemeinsam",
    credentialsUser: "Eigene pro Person",
    enabledTitle: "Aktiviert",
    enabledImageDescription:
      "Macht Bildgenerierung und -bearbeitung für Chats mit aktivierten Werkzeugaufrufen verfügbar.",
    availableInChatTitle: "Im Chat verfügbar",
    availableInChatDescription:
      "Deaktivieren, um dieses Modell gespeichert zu lassen, ohne es im Chat anzuzeigen.",
    disableModelLabel: "Modell deaktivieren",
    enableModelLabel: "Modell aktivieren",
    usageCostTitle: "Nutzungskosten",
    usageCostOpenRouter:
      "Die Chat-Nutzung erfasst jedes Bild mit der von OpenRouter gemeldeten Gebühr.",
    usageCostCustom:
      "Schätzt die Bildkosten anhand des Token-Verbrauchs, den das Backend für jedes Bild meldet. Ohne Verbrauchsdaten werden keine Bildkosten berechnet.",
    usageCostDefault:
      "Schätzt die Bildkosten in der Chat-Nutzung. Anbieter berechnen Bilder als Ausgabe-Token, daher sind Größe und Qualität bereits in jeder Zählung enthalten.",
    usageCostOpenRouterNotice:
      "Für OpenRouter-Bildmodelle sind keine Tarife erforderlich.",
    perUserSaveFirst:
      "Speichere dieses Modell und hinterlege anschließend unter „Personen“ die individuellen Schlüssel oder Endpunkte.",
    addModels_one: "{{count}} Modell hinzufügen",
    addModels_other: "{{count}} Modelle hinzufügen",
    errors: {
      invalidProviderOptions:
        "Anbieteroptionen müssen ein gültiges JSON-Objekt sein: {{error}}",
      invalidJson: "Ungültiges JSON",
      invalidImagePricing:
        "Gib Eingabe- und Ausgabetarife als nichtnegative Zahlen ein.",
      invalidChatPricing: "Gib alle vier Tarife als nichtnegative Zahlen ein.",
      updateAppForProvider:
        "Aktualisiere die App, um Modelle zu bearbeiten, die {{provider}} verwenden.",
      invalidInput: "Ungültige Eingabe",
      invalidModel: "{{model}}: {{error}}",
      tooManyHeaders: "Ein Modell kann höchstens {{max}} Anfrage-Header senden",
      emptyHeaderName: "Namen von Anfrage-Headern dürfen nicht leer sein",
      invalidHeaderName: "„{{name}}“ ist kein gültiger Name für einen Anfrage-Header",
      reservedHeaderName:
        "Der Anfrage-Header {{name}} wird von der App festgelegt und kann nicht geändert werden",
      duplicateHeaderName: "Der Anfrage-Header {{name}} ist doppelt aufgeführt",
      missingHeaderValue: "Der Anfrage-Header {{name}} benötigt einen Wert",
      headerValueTooLong: "Der Wert des Anfrage-Headers {{name}} ist zu lang",
      invalidHeaderValue:
        "Der Wert des Anfrage-Headers {{name}} enthält Zeichen, die HTTP-Header nicht übertragen können",
    },
    testConnectionTitle: "Verbindung testen",
  },
  connection: {
    providerTitle: "Anbieter",
    providerDescription:
      "Legt Modellerkennung, Authentifizierung und Laufzeitverhalten fest.",
    customOpenAiCompatible: "Benutzerdefiniert (OpenAI-kompatibel)",
    apiFormatTitle: "API-Format",
    apiFormatAutoDescription: "Wähle das Protokoll, das dieser Endpunkt bereitstellt.",
    apiFormatAutomatic: "Automatisch",
    apiFormatDescriptions: {
      "openai-images": "Für OpenAI-kompatible /images/generations-Endpunkte.",
      "openai-chat": "Für OpenAI-kompatible /chat/completions-Endpunkte.",
      "openai-responses": "Für Open-Responses-kompatible /responses-Endpunkte.",
      "anthropic-messages": "Für Anthropic-kompatible /messages-Endpunkte.",
    },
    endpointTitle: "Endpunkt",
    endpointLocalDescription:
      "Basis-URL für die Modell-API. Wenn OvertChat in Docker läuft, verwende host.docker.internal statt localhost.",
    endpointDescription: "Basis-URL für die Modell-API.",
    apiKeyTitle: "API-Schlüssel",
    apiKeyOptionalDescription:
      "Dieser Schlüssel gilt für alle, die unter „Personen“ keinen eigenen Schlüssel hinterlegt haben. Lass das Feld leer, wenn alle einen eigenen Schlüssel verwenden müssen.",
    apiKeyRequiredFor: "Erforderlich für {{provider}}.",
    apiKeyOptionalLocalDescription: "Optional für lokale oder eigene Endpunkte.",
    apiKeyUnknownProvider:
      "Gib den Schlüssel ein, den {{provider}} benötigt, falls vorhanden.",
    requiredPlaceholder: "Erforderlich",
    optionalPlaceholder: "Optional",
    previouslyUsedGroupLabel: "Zuvor verwendete API-Schlüssel",
    previouslyUsed: "Zuvor verwendet:",
    modelTitle: "Modell",
    modelImageDescription: "Wähle ein Bildmodell oder gib seine ID manuell ein.",
    modelChatDescription: "Wähle ein abgerufenes Modell oder gib eine ID ein.",
    modelsChatDescription:
      "Wähle ein oder mehrere abgerufene Modelle oder gib IDs durch Kommas getrennt ein.",
    chooseModels: "Modelle auswählen",
    modelsSelected_one: "{{count}} Modell ausgewählt",
    modelsSelected_other: "{{count}} Modelle ausgewählt",
    alreadyAdded: "Hinzugefügt",
    selectedModelsLabel: "Hinzuzufügende Modelle",
    removeModel: "{{model}} entfernen",
    fetchedModelsLabel: "Abgerufene Modelle",
    noMatchingModels: "Keine passenden Modelle.",
    refresh: "Aktualisieren",
    fetch: "Abrufen",
    fetchingModels: "Verfügbare Modelle werden abgerufen",
    modelsFetched_one: "{{count}} Modell abgerufen",
    modelsFetched_other: "{{count}} Modelle abgerufen",
    addApiKeyToFetch: "Füge einen API-Schlüssel hinzu, um Modelle abzurufen.",
    autoFetchHint: "Modelle werden automatisch geladen, sobald sie bereit sind.",
    manualFetchHint: "Aktualisiere, um verfügbare Modelle zu laden.",
    enterManually: "Manuell eingeben",
    chooseFetchedModel: "Abgerufenes Modell auswählen",
    chooseFetchedModels: "Abgerufene Modelle auswählen",
    manualModelNotice:
      "Die aktuelle Modell-ID wurde vom Endpunkt nicht zurückgegeben, daher wird sie als manueller Eintrag beibehalten.",
    manualModelsNotice:
      "Der Endpunkt hat diese IDs nicht zurückgegeben, daher werden sie wie eingegeben beibehalten: {{models}}",
    repeatedModelsNotice:
      "Bereits hinzugefügt: {{models}}. Erneutes Hinzufügen erzeugt eine zweite Kopie.",
    severalModelsNotice_one:
      "{{count}} Modell wird mit den Standardeinstellungen für Name, Werkzeugaufrufe, Reasoning, Kontextfenster und Preise hinzugefügt. Du kannst diese Angaben anschließend bearbeiten.",
    severalModelsNotice_other:
      "{{count}} Modelle werden mit den Standardeinstellungen für Name, Werkzeugaufrufe, Reasoning, Kontextfenster und Preise hinzugefügt. Du kannst diese Angaben anschließend pro Modell bearbeiten.",
    searchModelsPlaceholder: "Modelle durchsuchen",
    searchModelsLabel: "Modelle durchsuchen",
  },
  customImage: {
    title: "Bildeinstellungen der API",
    description:
      "Verbinde eine OpenAI-kompatible Images-API und konfiguriere Generierung und Bearbeitung.",
    generationSizeTitle: "Generierungsgröße",
    generationSizeDescription:
      "Verwende eine von deinem Backend unterstützte Größe, zum Beispiel 512x512. Leer lassen, um den Standard des Backends zu verwenden. Chat-Vorschläge können diese Größe nicht überschreiben.",
    generationSizePlaceholder: "Backend-Standard",
    responseFormatTitle: "Antwortformat",
    responseFormatDescription:
      "URL-Antworten müssen eine eingebettete Bild-Data-URL enthalten.",
    responseFormatBase64: "Base64 (b64_json)",
    responseFormatUrl: "Data-URL (url)",
    supportsEditingTitle: "Unterstützt Bildbearbeitung",
    supportsEditingDescription:
      "Aktivieren, um hochgeladene oder generierte Bilder zu bearbeiten. Erfordert ein Backend und Modell, die /images/edits unterstützen.",
    editingSizeTitle: "Bearbeitungsgröße",
    editingSizeDescription:
      "Überschreibe die Generierungsgröße für Bearbeitungen, zum Beispiel 512x512. Leer lassen, um die Generierungsgröße zu verwenden, oder auto eingeben, um den Backend-Standard zu verwenden.",
    editingSizePlaceholder: "Wie Generierung",
    extraParamsTitle: "Zusätzliche Anfrageparameter",
    extraParamsDescription:
      "Optionales JSON-Objekt, zum Beispiel {\"seed\": 7}. Verwende dies für backendspezifische Qualitäts- oder Sampling-Einstellungen. Modell, Prompt, Größe, Antwortformat und Bildanzahl werden separat verwaltet.",
    invalidJsonObject: "Gib ein JSON-Objekt ein.",
    invalidValidJsonObject: "Gib ein gültiges JSON-Objekt ein.",
    reservedExtraParam: "{{key}} kann nicht in zusätzlichen Bildparametern festgelegt werden.",
    extraParamsTooLarge: "Zusätzliche Bildparameter dürfen höchstens 16 KiB groß sein.",
  },
  advanced: {
    title: "Erweitert",
    description: "Optionale Prompt- und anbieterspezifische Verhaltensweisen für dieses Modell.",
    hide: "Ausblenden",
    show: "Anzeigen",
    contextWindowTitle: "Kontextfenster",
    contextWindowDescription:
      "Maximale Anzahl an Token im Kontext dieses Modells. Ältere Teile des Chats werden automatisch zusammengefasst, um Platz für Antworten zu schaffen. Lass das Feld leer, um den erkannten Wert oder den Katalogwert zu verwenden.",
    contextWindowPlaceholder: "Automatisch erkannt",
    systemPromptTitle: "System-Prompt",
    systemPromptDescription: "Optionale Anweisungen, die vor jedem Chat gesendet werden.",
    systemPromptPlaceholder: "Du bist ein hilfreicher Assistent…",
    providerOptionsTitle: "Anbieteroptionen",
    providerOptionsDescription: "Optionale AI-SDK-Optionen für den ausgewählten Anbieter.",
    providerOptionsAriaLabel: "JSON der Anbieteroptionen",
    providerOptionsHint:
      "Muss ein JSON-Objekt mit den AI-SDK-Optionsschlüsseln des ausgewählten Anbieters sein.",
    providerOptionsMustBeObject: "Muss ein JSON-Objekt sein",
    pricing: {
      title: "Preisgestaltung",
      description:
        "USD pro 1 Mio. Token. Katalogtarife gelten automatisch, sofern keine eigenen Tarife aktiviert sind.",
      customRates: "Eigene Tarife",
      noCatalogPricing: "Keine Katalogpreise",
      customPricingLabel: "Eigene Preisgestaltung",
      input: "Eingabe",
      output: "Ausgabe",
      cacheRead: "Cache-Lesen",
      cacheWrite: "Cache-Schreiben",
      tieredCustomHint: "Einheitliche eigene Tarife ersetzen die Kontextstufen des Katalogs.",
      tieredCatalogHint: "Kontextstufen gelten automatisch.",
      customHint: "Diese Tarife gelten für zukünftige Generierungen.",
      noCatalogHint:
        "Aktiviere die eigene Preisgestaltung, um Tarife für dieses Modell einzugeben.",
      useCatalogPricing: "Katalogpreise verwenden",
      removeCustomPricing: "Eigene Preisgestaltung entfernen",
    },
  },
  thinking: {
    title: "Reasoning",
    description:
      "Lege fest, welche Reasoning-Stufen im Chat zur Auswahl stehen und welche Felder bei jeder Stufe mitgesendet werden.",
    levelsTitle: "Stufen",
    levelsCustomDescription: "Eigene Stufen ersetzen die Katalogwerte und die automatisch erkannten Werte.",
    levelsKnownDescription: "Bekannte Stufen: {{levels}} (Standard {{defaultLevel}}).",
    levelsUnknownDescription:
      "Für dieses Modell sind keine Reasoning-Stufen bekannt. Wähle „Benutzerdefiniert“, um sie festzulegen.",
    modeAutomatic: "Automatisch",
    modeCustom: "Benutzerdefiniert",
    presetsTitle: "Voreinstellungen",
    presetsDescription: "Ersetze die Anfragefelder durch eine gängige Konvention.",
    presetNone: "Keine",
    presetDescriptions: {
      enable_thinking: "An/Aus über chat_template_kwargs.enable_thinking",
      thinking: "An/Aus über chat_template_kwargs.thinking",
      reasoning_effort: "Niedrig, mittel und hoch über reasoning_effort",
      None: "Auswahl der Reasoning-Stufe ausblenden",
    },
    requestFieldsTitle: "Anfragefelder",
    requestFieldsDescription:
      "Gib pro Stufe einen Eintrag an: on, off, minimal, low, medium, high, xhigh oder max. Die Felder des Eintrags werden in die Anfrage übernommen. Mit null entfernst du ein Feld. Ein leeres Objekt blendet die Auswahl der Reasoning-Stufe aus.",
    requestFieldsAriaLabel: "JSON-Anfragefelder für Reasoning",
    requestFieldsMustBeObject:
      "Muss ein JSON-Objekt sein, dessen Werte Objekte sind.",
    defaultLevelTitle: "Standardstufe",
    defaultLevelDescription:
      "Diese Stufe gilt, wenn die Anfrage kein Reasoning-Feld enthält. Im Chat ist sie als Standard gekennzeichnet.",
    chooseLevel: "Stufe auswählen",
    checkTitle: "Prüfen",
    checkDescription:
      "Rendert die Prompt-Vorlage für jede Stufe, ohne eine Antwort zu generieren. Felder, die der Server außerhalb der Vorlage verarbeitet, werden nicht wiedergegeben.",
    checkWithServer: "Mit Server prüfen",
    useAsDefault: "{{level}} als Standard verwenden",
    checkUnavailable:
      "Dieser Server hat keinen Endpunkt zum Rendern von Vorlagen, daher können die Felder nicht ohne Generierung geprüft werden.",
    checkRejected: "Der Server hat die Felder für {{levels}} abgelehnt.",
    checkIdentical: "{{levels}} rendern denselben Prompt.",
    checkDistinct: "Jede Stufe rendert einen eigenen Prompt.",
    checkMatchesDefault: "Ohne Reasoning-Felder erzeugt der Server denselben Prompt wie für {{level}}.",
    levels: {
      on: "An",
      off: "Aus",
      minimal: "Minimal",
      low: "Niedrig",
      medium: "Mittel",
      high: "Hoch",
      xhigh: "Sehr hoch",
      max: "Maximal",
    },
    unknownLevel: "Unbekannte Reasoning-Stufe „{{level}}“. Verwende {{levels}}.",
    missingOnOffOrEffort:
      "Konfiguriere entweder on und off oder mindestens eine Reasoning-Stufe.",
    missingDefaultLevel: "Wähle die Standardstufe für Reasoning auf diesem Server.",
    defaultLevelNotConfigured:
      "Wähle als Standard eine der konfigurierten Reasoning-Stufen.",
    onOnlyDefaultWithEfforts:
      "Wenn du Reasoning-Stufen konfigurierst, steht „on“ nur als Standardstufe zur Auswahl.",
    checking: "Wird geprüft…",
  },
  userCredentials: {
    title: "Personen",
    description:
      "Jede Person kann mit ihrem eigenen Schlüssel und Endpunkt chatten. Lass ein Feld leer, um die des Modells zu verwenden.",
    loadError: "Personen konnten nicht geladen werden",
    loading: "Personen werden geladen…",
    removedTitle: "Verwendet die Anmeldedaten des Modells",
    savedTitle: "Anmeldedaten gespeichert",
    saveErrorTitle: "Anmeldedaten konnten nicht gespeichert werden",
    saveErrorFallback: "Anfrage fehlgeschlagen",
    statusOwnKey: "eigener Schlüssel {{maskedKey}}",
    statusOwnEndpoint: "eigener Endpunkt {{baseUrl}}",
    statusOwnBoth: "eigener Schlüssel {{maskedKey}} · eigener Endpunkt {{baseUrl}}",
    statusDefault: "Verwendet Schlüssel und Endpunkt des Modells",
    apiKeyLabel: "API-Schlüssel für {{who}}",
    apiKeyPlaceholder: "Leer lassen, um den Schlüssel des Modells zu verwenden",
    endpointLabel: "Endpunkt für {{who}}",
    endpointPlaceholder: "Leer lassen, um {{baseUrl}} zu verwenden",
    saveLabel: "Anmeldedaten für {{who}} speichern",
    removeLabel: "Anmeldedaten für {{who}} entfernen",
    change: "Ändern",
    changeLabel: "Anmeldedaten für {{who}} ändern",
    setUp: "Einrichten",
    setUpLabel: "Anmeldedaten für {{who}} einrichten",
  },
  mobile: {
    validation: {
      nameAndModelRequired: "Gib einen Anzeigenamen und eine Modell-ID ein.",
      invalidEndpoint: "Verwende einen HTTP- oder HTTPS-Endpunkt.",
      apiKeyRequired: "Gib den API-Schlüssel des Anbieters ein.",
      providerOptionsObject: "Anbieteroptionen müssen ein JSON-Objekt sein.",
      invalidContextWindow: "Das Kontextfenster muss eine positive ganze Zahl sein.",
      invalidPricing: "Die Preisgestaltung muss nichtnegative Zahlen enthalten.",
    },
    list: {
      availableTitle: "Verfügbare Modelle",
      doneReorderingLabel: "Neuordnung der Modelle abschließen",
      reorderLabel: "Modelle neu anordnen",
      reorder: "Neu anordnen",
      savingOrder: "Reihenfolge wird gespeichert…",
      reorderHint:
        "Verwende die Pfeile, um die Modellreihenfolge für alle festzulegen. Änderungen werden automatisch gespeichert.",
      sectionDescription:
        "Öffne ein Modell, um es zu bearbeiten, zu testen oder die Verfügbarkeit zu ändern.",
      rowDetailChat: "{{provider}} · Chat",
      rowDetailImage: "{{provider}} · Bild",
      statusEnabled: "Aktiviert",
      statusDisabled: "Deaktiviert",
      statusEnabledTask: "Aktiviert · Aufgabenmodell",
      statusDisabledTask: "Deaktiviert · Aufgabenmodell",
      noMatchesTitle: "Keine passenden Modelle",
      noMatchesDetail: "Versuche einen anderen Namen oder Anbieter.",
      emptyDetail: "Füge dein erstes Chat- oder Bildmodell hinzu.",
      backgroundTasksDescription:
        "Das Aufgabenmodell erzeugt Chat-Titel für alle auf diesem Server.",
      searchTaskModel: "Aufgabenmodell suchen",
      emptyTitle: "Keine Modelle konfiguriert",
    },
    editor: {
      notFound: "Modell existiert nicht mehr.",
      availabilityTitle: "Verfügbarkeit",
      imageAvailabilityDescription:
        "Wenn du dieses Bildmodell aktivierst, wird das andere Bildmodell deaktiviert.",
      connectionDescription:
        "Konfigurierte Modelle werden von allen auf diesem Server gemeinsam verwendet.",
      endpointHint: "Adresse, die von deinem OvertChat-Server erreichbar ist.",
      discoverModels: "Modelle ermitteln",
      noModelsDiscovered: "Keine Modelle gefunden. Gib eine Modell-ID manuell ein.",
      discoveredModels: "Ermittelte Modelle",
      searchProvider: "Anbieter suchen",
      searchDiscoveredModels: "Ermittelte Modelle durchsuchen",
      modelIdLabel: "Modell-ID",
      hideAdvanced: "Erweiterte Einstellungen ausblenden",
      showAdvanced: "Erweiterte Einstellungen anzeigen",
      contextWindowHint: "Leer lassen für automatische Erkennung.",
      contextWindowHintDetected:
        "Leer lassen für automatische Erkennung ({{tokens}} Token).",
      providerOptionsLabel: "Anbieteroptionen (JSON)",
      pricing: {
        input: "Eingabepreis",
        output: "Ausgabepreis",
        cacheRead: "Cache-Lesepreis",
        cacheWrite: "Cache-Schreibpreis",
        unitHint: "USD pro 1 Million Token",
      },
      imageOptionsTitle: "Bildoptionen",
      imageOptionsDescription:
        "Größe, Antwortformat, Bearbeitungsunterstützung und zusätzliche Anfragefelder.",
      connectedInMs: "Verbunden in {{elapsedMs}} ms.",
      save: "Modell speichern",
      manageTitle: "Modell verwalten",
      deleteAction: "Modell löschen",
      deleteMessage:
        "{{label}} ist für neue Anfragen nicht mehr verfügbar. Bestehende Chats bleiben erhalten.",
    },
  },
  preferences: {
    loadDefaultFailed: "Standardmodell konnte nicht geladen werden",
    saveDefaultFailed: "Standardmodell konnte nicht gespeichert werden",
  },
  providers: {
    custom: "Benutzerdefiniert",
  },
} as const;
