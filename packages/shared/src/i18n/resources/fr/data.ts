import type { Translation } from "../../catalog";

export const data: Translation["data"] = {
  title: "Données",
  description:
    "Importez des chats depuis d’autres plateformes ou exportez les vôtres.",
  import: {
    title: "Importer",
    description:
      "Compatible avec ChatGPT, Claude.ai, OpenWebUI et les exports OvertChat.",
    fileTitle: "Fichier à importer",
    fileDescription:
      "Choisissez un fichier JSON ou ZIP téléchargé. L’import conserve le texte visible et le raisonnement des chats, mais pas les pièces jointes, les images ni les branches.",
    importing: "Importation…",
    chooseFile: "Choisir un fichier",
    failedWithStatus: "Échec de l’importation ({{status}})",
    failed: "Échec de l’importation.",
    completeTitle: "Importation terminée",
    completeChats_one: "{{count}} chat importé depuis {{format}}.",
    completeChats_many: "{{count}} chats importés depuis {{format}}.",
    completeChats_other: "{{count}} chats importés depuis {{format}}.",
    completeWithMemories:
      "{{chats}} et {{memories}} importés depuis {{format}}.",
    chatCount_one: "{{count}} chat",
    chatCount_many: "{{count}} chats",
    chatCount_other: "{{count}} chats",
    memoryCount_one: "{{count}} souvenir",
    memoryCount_many: "{{count}} souvenirs",
    memoryCount_other: "{{count}} souvenirs",
  },
  export: {
    title: "Exporter",
    description:
      "Téléchargez tous vos chats dans un seul fichier JSON OvertChat.",
    fileTitle: "Fichier d’export",
    fileDescription:
      "Utilisez ce fichier pour une sauvegarde ou un réimport sans perte.",
    download: "Télécharger l’export",
  },
  sharedChats: {
    title: "Chats partagés",
    description: "Gérez les liens publics vers vos chats.",
    loading: "Chargement des chats partagés…",
    updated: "Mis à jour le {{date}}",
    unshare: "Arrêter le partage",
    empty: "Aucun chat partagé.",
  },
  mobile: {
    export: {
      description:
        "Enregistrez vos chats dans un fichier JSON OvertChat pour les sauvegarder ou les réimporter.",
      action: "Exporter les chats",
      failedWithStatus: "Impossible d’exporter les chats ({{status}}).",
      saved: "Export enregistré dans le dossier sélectionné.",
    },
    import: {
      description:
        "Exports JSON ou ZIP de ChatGPT, Claude.ai, OpenWebUI et OvertChat, jusqu’à 50 Mo. Le texte visible et le raisonnement sont conservés ; les pièces jointes, les images et les branches ne sont pas importés.",
      chooseFile: "Choisir le fichier à importer",
      tooLarge: "Les fichiers à importer doivent faire 50 Mo ou moins.",
      confirmTitle: "Importer les chats ?",
      confirmMessage:
        "Importer {{name}} dans votre compte ? Importer à nouveau le même fichier peut créer des doublons.",
      complete: "{{chats}}, {{messages}} et {{memories}} importés.",
      messageCount_one: "{{count}} message",
      messageCount_many: "{{count}} messages",
      messageCount_other: "{{count}} messages",
    },
  },
};
