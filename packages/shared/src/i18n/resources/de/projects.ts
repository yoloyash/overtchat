export const projects = {
  settingsLabel: "Projekteinstellungen",
  nameInputLabel: "Projektname",
  renameTitle: "Projekt umbenennen",
  actionsLabel: "Projektaktionen",
  deleteProject: "Projekt löschen",
  actions: {
    newChatIn: "Neuer Chat in {{name}}",
    removeFromProject: "Aus Projekt entfernen",
  },
  deleteDialog: {
    title: "Projekt löschen?",
    description:
      "<name>{{name}}</name> wird gelöscht. Chats darin werden in deine Hauptliste verschoben.",
  },
  toast: {
    renameError: "Projekt konnte nicht umbenannt werden",
    deletedTitle: "Projekt gelöscht",
    deletedDescription:
      "Die Chats aus dem Projekt wurden in deine Hauptliste verschoben.",
  },
  errors: {
    renameFallback: "Der Projektname wurde nicht geändert.",
    deleteFallback: "Projekt konnte nicht gelöscht werden.",
  },
  chats: {
    heading: "Chats",
    filterPlaceholder: "Chats filtern",
    empty: {
      title: "Noch keine Chats",
      description:
        "Starte oben einen Chat. Alle Chats hier verwenden die Anweisungen und das Standardmodell dieses Projekts.",
      noMatches: "Keine Chats entsprechen <query>{{query}}</query>.",
    },
    renameInputLabel: "Chat-Titel",
    pinned: "Angeheftet",
    responding: "Antwortet…",
    actionsLabel: "Aktionen für {{title}}",
    deleteDialog: {
      title: "Chat löschen?",
      description: "<title>{{title}}</title> wird dauerhaft gelöscht.",
    },
    toast: {
      deleted: "Chat gelöscht",
      renameError: "Chat konnte nicht umbenannt werden",
      removedTitle: "Aus Projekt entfernt",
      removedDescription: "Der Chat wurde in deine Hauptliste verschoben.",
      moveError: "Chat konnte nicht verschoben werden",
    },
    errors: {
      deleteFailed: "Löschen fehlgeschlagen",
      renameFallback: "Der Chat-Titel wurde nicht geändert.",
      moveFallback: "Der Chat blieb, wo er war.",
    },
  },
  files: {
    sectionLabel: "Projektdateien",
    title: "Dateien",
    description: "Das Modell kann diese Dateien in jedem Chat dieses Projekts lesen.",
    addFiles: "Dateien hinzufügen",
    inputLabel: "Hinzuzufügende Projektdateien",
    loadError: "Die Projektdateien konnten nicht geladen werden.",
    pages_one: "{{count}} Seite",
    pages_other: "{{count}} Seiten",
    fromChat: "aus <chatLink>{{chat}}</chatLink>",
    fromUnnamedChat: "aus <chatLink>einem Chat</chatLink>",
    removeFileLabel: "{{filename}} aus dem Projekt entfernen",
    footer:
      "{{used}} von {{max}} Dateien. Das Modell liest und durchsucht sie mit den Dateiwerkzeugen, wenn eine Frage es erfordert.",
    toast: {
      limitTitle_one: "Ein Projekt fasst bis zu {{count}} Datei",
      limitTitle_other: "Ein Projekt fasst bis zu {{count}} Dateien",
      limitPartial_one:
        "Aus deiner Auswahl wurde nur {{count}} Datei hinzugefügt: die erste.",
      limitPartial_other:
        "Nur die ersten {{count}} ausgewählten Dateien wurden hinzugefügt.",
      limitFull: "Entferne eine Datei, um eine weitere hinzuzufügen.",
      addError: "{{filename}} konnte nicht hinzugefügt werden",
      removeError: "{{filename}} konnte nicht entfernt werden",
    },
    errors: {
      addFallback: "Die Datei wurde nicht hinzugefügt.",
      removeFallback: "Die Datei ist weiterhin im Projekt.",
    },
    fallbackFile: "Datei",
  },
  instructions: {
    title: "Anweisungen",
    description: "Werden jedem Chat in diesem Projekt hinzugefügt.",
    edit: "Anweisungen bearbeiten",
    add: "Anweisungen hinzufügen",
    dialogTitle: "Projektanweisungen",
    dialogDescription:
      "Sage dem Modell, wie es in {{name}} antworten soll: Kontext, Ton oder Vorlieben, die es immer befolgen soll.",
    placeholder:
      "z. B. Antworte immer in knappen Stichpunkten. Gehe davon aus, dass die lesende Person eine erfahrene Entwicklerin oder ein erfahrener Entwickler ist.",
    unsavedChanges: "Nicht gespeicherte Änderungen",
    toast: {
      saved: "Anweisungen gespeichert",
      saveError: "Anweisungen konnten nicht gespeichert werden",
    },
    errors: {
      saveFallback: "Die Projektanweisungen wurden nicht geändert.",
    },
  },
  model: {
    title: "Standardmodell",
    description: "Neue Chats in diesem Projekt starten mit diesem Modell.",
    accountDefault: "Kontostandard",
    noModels: "Keine Modelle konfiguriert",
    unavailable:
      "Das ausgewählte Modell ist nicht verfügbar, daher verwenden neue Chats deinen Kontostandard.",
    toast: {
      changeError: "Standardmodell konnte nicht geändert werden",
    },
    errors: {
      changeFallback: "Bitte versuche es erneut.",
    },
  },
  saveToProject: {
    inProject: "Im Projekt",
    saveToProject: "Im Projekt speichern",
    inProjectTitle: "In {{project}}. Speichere erneut, um zu ersetzen oder beide zu behalten.",
    saveToProjectTitle: "In {{project}} speichern",
    conflictDialog: {
      title: "{{filename}} ersetzen?",
      description:
        "<project>{{project}}</project> hat bereits eine Datei mit diesem Namen. Beim Ersetzen bleiben vergangene Chats unverändert; beim Behalten beider erhält die neue Datei einen nummerierten Namen.",
      keepBoth: "Beide behalten",
      replace: "Ersetzen",
    },
    toast: {
      alreadyInProject: "Bereits in {{project}}",
      savedToProject: "In {{project}} gespeichert",
      openProject: "Projekt öffnen",
      saveError: "{{filename}} konnte nicht gespeichert werden",
    },
    errors: {
      uploadFailed: "Hochladen fehlgeschlagen ({{status}})",
      saveFallback: "Die Datei wurde nicht zum Projekt hinzugefügt.",
    },
  },
  mobile: {
    renamedToast: "Umbenannt",
    renameError: "Projekt konnte nicht umbenannt werden",
    changeModelError: "Standardmodell konnte nicht geändert werden",
    deleteError: "Projekt konnte nicht gelöscht werden",
    notFound: "Projekt nicht gefunden",
    renameProjectLabel: "{{name}} umbenennen",
    chatCount_one: "{{count}} Chat",
    chatCount_other: "{{count}} Chats",
    settingsHeading: "EINSTELLUNGEN",
    instructionsPlaceholderDetail:
      "Kontext hinzufügen, dem das Modell immer folgen soll",
    accountDefaultWithModel: "Kontostandard · {{model}}",
    chatsHeading: "CHATS",
    chatsHeadingCount: "CHATS · {{count}}",
    emptyChatsDescription:
        "Alle Chats hier verwenden die Anweisungen, Dateien und das Standardmodell dieses Projekts.",
    deleteDialogMessage:
      "{{name}} wird gelöscht. Chats darin werden in deine Hauptliste verschoben.",
    instructions: {
      saveError: "Anweisungen konnten nicht gespeichert werden",
      sheetSubtitle:
        "Werden jedem Chat in {{name}} hinzugefügt: Kontext, Ton oder Vorlieben, die das Modell immer berücksichtigen soll.",
      saveLabel: "Anweisungen speichern",
    },
    files: {
      heading: "DATEIEN",
      headingCount: "DATEIEN · {{count}} VON {{max}}",
      imageNotAllowedTitle: "{{name}} ist ein Bild",
      imageNotAllowedMessage: "Projektdateien sind Dokumente und Text.",
      addError: "{{filename}} konnte nicht hinzugefügt werden",
      removeError: "{{filename}} konnte nicht entfernt werden",
      retryLoadLabel: "Projektdateien erneut laden",
      loadErrorTap: "Dateien konnten nicht geladen werden. Zum Wiederholen tippen.",
      metaFromChat: " · aus <chatLink>{{chat}}</chatLink>",
      metaFromUnnamedChat: " · aus <chatLink>einem Chat</chatLink>",
      uploadingLabel: "{{name}} wird hochgeladen",
      addFilesHint:
        "Dateien, die das Modell in jedem Chat dieses Projekts lesen kann",
      addFilesExistingDetail:
        "Das Modell liest und durchsucht sie, wenn eine Frage es erfordert.",
      removeConfirmTitle: "Aus Projekt entfernen?",
      removeConfirmMessage:
        "{{filename}} ist für Chats in diesem Projekt nicht mehr verfügbar. Nachrichten, die die Datei angehängt haben, behalten ihre Kopie.",
    },
  },
} as const;
