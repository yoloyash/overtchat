export const personalization = {
  title: "Personalisierung",
  description:
    "Sag OvertChat, was es über dich wissen soll, und verwalte, was es sich für künftige Chats merkt.",
  loading: "Personalisierung wird geladen…",
  loadError: "Personalisierung konnte nicht geladen werden.",
  profile: {
    title: "Über dich",
    description:
      "Diese Felder können nur hier geändert werden. Leere Felder werden nicht zum Modellkontext hinzugefügt.",
    enabled: {
      title: "Personalisierung verwenden",
      description:
        "Füge dein Profil und gespeicherte Erinnerungen in Chats ein und erlaube Modellen, Erinnerungen zu verwalten, wenn sie darum gebeten werden. Temporäre Chats verwenden niemals Personalisierung.",
    },
    preferredName: {
      title: "Bevorzugter Name",
      description: "Wie soll OvertChat dich nennen?",
    },
    occupation: {
      title: "Beruf",
    },
    about: {
      title: "Mehr über dich",
      description: "Interessen, Werte oder Vorlieben, die berücksichtigt werden sollen.",
    },
    optionalPlaceholder: "Optional",
    savedToast: "Personalisierung gespeichert",
    saveError: "Personalisierung konnte nicht gespeichert werden.",
  },
  memories: {
    title: "Gespeicherte Erinnerungen",
    description:
      "Modelle können diese Einträge hinzufügen, aktualisieren oder entfernen, wenn du sie ausdrücklich bittest, sich etwas zu merken oder zu vergessen. Dein Profil und deine Erinnerungen teilen sich ein Kontextbudget von 4 KiB.",
    usageTooltip:
      "{{bytes}} von {{limit}} Kontextbytes, einschließlich Profil · {{entries}} von {{entryLimit}} Erinnerungen",
    usageBadge: "{{percent}} % verwendet",
    clearedToast: "Erinnerungen gelöscht",
    add: "Erinnerung hinzufügen",
    searchPlaceholder: "Erinnerungen durchsuchen",
    emptyTitle: "Noch keine Erinnerungen gespeichert",
    emptyDescription:
      "Bitte OvertChat, sich etwas zu merken, oder lege selbst eine Erinnerung an.",
    noMatches: "Keine Erinnerungen zu <query>{{query}}</query> gefunden.",
    updated: "Aktualisiert am {{date}}",
    editAriaLabel: "{{key}} bearbeiten",
    editTitle: "Erinnerung bearbeiten",
    dialog: {
      description:
        "Gespeicherte Erinnerungen werden in zukünftige Chats einbezogen, wenn die Personalisierung aktiviert ist.",
      valueLabel: "Woran soll OvertChat sich erinnern?",
      valueAriaLabel: "Wert der Erinnerung",
      valuePlaceholder: "Bevorzuge knappe Antworten.",
      keyLabel: "Bezeichnung",
      keyAriaLabel: "Schlüssel der Erinnerung",
      keyHint:
        "Wird verwendet, um diese Erinnerung später zu aktualisieren. Beginne mit einem Buchstaben und verwende Kleinbuchstaben, Zahlen oder Unterstriche.",
      updatedToast: "Erinnerung aktualisiert",
      addedToast: "Erinnerung hinzugefügt",
      updateError: "Erinnerung konnte nicht aktualisiert werden.",
      addError: "Erinnerung konnte nicht hinzugefügt werden.",
    },
    deleteDialog: {
      ariaLabel: "{{key}} löschen",
      buttonTitle: "Erinnerung löschen",
      title: "Diese Erinnerung löschen?",
      description:
        "OvertChat wird sie nicht mehr in zukünftige Unterhaltungen einbeziehen.",
      deletedToast: "Erinnerung gelöscht",
      error: "Erinnerung konnte nicht gelöscht werden.",
    },
    clearDialog: {
      trigger: "Alle löschen",
      title: "Alle Erinnerungen löschen?",
      description:
        "Dadurch werden alle gespeicherten Erinnerungen dauerhaft gelöscht. Deine Profilfelder sind nicht betroffen.",
      clearing: "Wird gelöscht…",
      error: "Erinnerungen konnten nicht gelöscht werden.",
    },
    searchLabel: "Erinnerungen durchsuchen",
  },
  mobile: {
    openOnWeb: "Im Web öffnen",
    profile: {
      description: "Leere Felder werden nicht zum Modellkontext hinzugefügt.",
      enabledDescription:
        "Füge dein Profil und deine Erinnerungen in Chats ein und erlaube Modellen, Erinnerungen zu verwalten, wenn sie darum gebeten werden. Temporäre Chats verwenden sie niemals.",
      saveError: "Personalisierung konnte nicht gespeichert werden.",
      saveLabel: "Personalisierung speichern",
    },
    memories: {
      description:
        "Modelle können diese Einträge ändern, wenn du sie ausdrücklich bittest, sich etwas zu merken oder zu vergessen. Dein Profil und deine Erinnerungen teilen sich ein Kontextbudget von 4 KiB.",
      deleteError: "Erinnerung konnte nicht gelöscht werden",
      clearError: "Erinnerungen konnten nicht gelöscht werden",
      usageAccessibility:
        "{{percent}} % verwendet, {{bytes}} von {{limit}} Kontextbytes, {{entries}} von {{entryLimit}} Erinnerungen",
      usageDetail: "{{bytes}} von {{limit}} Bytes · {{entries}} von {{entryLimit}} Erinnerungen",
      clearAllLabel: "Alle Erinnerungen löschen",
      noMatches: "Keine Erinnerungen zu „{{query}}“ gefunden.",
      saveError: "Erinnerung konnte nicht gespeichert werden.",
      keyHint:
        "Beginne mit einem Buchstaben und verwende Kleinbuchstaben, Zahlen oder Unterstriche.",
    },
  },
} as const;
