export const data = {
  title: "Daten",
  description: "Importiere Chats von anderen Plattformen oder exportiere deine eigenen.",
  import: {
    title: "Import",
    description:
      "Unterstützt Exporte von ChatGPT, Claude.ai, OpenWebUI und OvertChat.",
    fileTitle: "Datei importieren",
    fileDescription:
      "Wähle eine heruntergeladene JSON- oder ZIP-Datei. Sichtbare Chattexte und Reasoning werden übernommen. Anhänge, Bilder und Chat-Verzweigungen werden nicht importiert.",
    importing: "Wird importiert…",
    chooseFile: "Datei auswählen",
    failedWithStatus: "Import fehlgeschlagen ({{status}})",
    failed: "Import fehlgeschlagen.",
    completeTitle: "Import abgeschlossen",
    completeChats_one: "{{count}} Chat aus {{format}} importiert.",
    completeChats_other: "{{count}} Chats aus {{format}} importiert.",
    completeWithMemories: "{{chats}} und {{memories}} aus {{format}} importiert.",
    chatCount_one: "{{count}} Chat",
    chatCount_other: "{{count}} Chats",
    memoryCount_one: "{{count}} Erinnerung",
    memoryCount_other: "{{count}} Erinnerungen",
  },
  export: {
    title: "Export",
    description: "Lade alle Chats als eine einzige OvertChat-JSON-Datei herunter.",
    fileTitle: "Datei exportieren",
    fileDescription:
      "Verwende diese Datei für ein Backup oder einen verlustfreien erneuten Import.",
    download: "Export herunterladen",
  },
  sharedChats: {
    title: "Geteilte Chats",
    description: "Verwalte öffentliche Links zu deinen Unterhaltungen.",
    loading: "Geteilte Chats werden geladen…",
    updated: "Aktualisiert am {{date}}",
    unshare: "Freigabe aufheben",
    empty: "Keine geteilten Chats.",
  },
  mobile: {
    export: {
      description:
        "Speichere deine Chats als OvertChat-JSON-Datei für ein Backup oder einen erneuten Import.",
      action: "Chats exportieren",
      failedWithStatus: "Chats konnten nicht exportiert werden ({{status}}).",
      saved: "Export im ausgewählten Ordner gespeichert.",
    },
    import: {
      description:
        "ChatGPT-, Claude.ai-, OpenWebUI- und OvertChat-Exporte als JSON oder ZIP, bis zu 50 MB. Sichtbarer Text und Reasoning bleiben erhalten; Anhänge, Bilder und Verzweigungen werden nicht importiert.",
      chooseFile: "Importdatei auswählen",
      tooLarge: "Importdateien dürfen höchstens 50 MB groß sein.",
      confirmTitle: "Chats importieren?",
      confirmMessage:
        "{{name}} in dein Konto importieren? Ein erneuter Import derselben Datei kann Duplikate erzeugen.",
      complete: "{{chats}}, {{messages}} und {{memories}} importiert.",
      messageCount_one: "{{count}} Nachricht",
      messageCount_other: "{{count}} Nachrichten",
    },
  },
} as const;
