import type { Translation } from "../../catalog";

export const projects: Translation["projects"] = {
  settingsLabel: "Paramètres du projet",
  nameInputLabel: "Nom du projet",
  renameTitle: "Renommer le projet",
  actionsLabel: "Actions du projet",
  deleteProject: "Supprimer le projet",
  actions: {
    newChatIn: "Nouveau chat dans {{name}}",
    removeFromProject: "Retirer du projet",
  },
  deleteDialog: {
    title: "Supprimer le projet ?",
    description:
      "<name>{{name}}</name> sera supprimé. Les chats qu’il contient rejoindront votre liste principale.",
  },
  toast: {
    renameError: "Impossible de renommer le projet",
    deletedTitle: "Projet supprimé",
    deletedDescription:
      "Les chats du projet ont rejoint votre liste principale.",
  },
  errors: {
    renameFallback: "Le nom du projet n’a pas été modifié.",
    deleteFallback: "Impossible de supprimer le projet.",
  },
  chats: {
    heading: "Chats",
    filterPlaceholder: "Filtrer les chats",
    empty: {
      title: "Aucun chat pour l’instant",
      description:
        "Démarrez un chat ci-dessus. Les chats ici partagent les instructions et le modèle par défaut de ce projet.",
      noMatches: "Aucun chat ne correspond à <query>{{query}}</query>.",
    },
    renameInputLabel: "Titre du chat",
    pinned: "Épinglé",
    responding: "Réponse en cours…",
    actionsLabel: "Actions pour {{title}}",
    deleteDialog: {
      title: "Supprimer le chat ?",
      description: "<title>{{title}}</title> sera définitivement supprimé.",
    },
    toast: {
      deleted: "Chat supprimé",
      renameError: "Impossible de renommer le chat",
      removedTitle: "Retiré du projet",
      removedDescription: "Le chat a rejoint votre liste principale.",
      moveError: "Impossible de déplacer le chat",
    },
    errors: {
      deleteFailed: "Impossible de supprimer",
      renameFallback: "Le titre du chat n’a pas été modifié.",
      moveFallback: "Le chat est resté à sa place.",
    },
  },
  files: {
    sectionLabel: "Fichiers du projet",
    title: "Fichiers",
    description:
      "Documents de référence que le modèle peut lire dans tous les chats de ce projet.",
    addFiles: "Ajouter des fichiers",
    inputLabel: "Fichiers du projet à ajouter",
    loadError: "Impossible de charger les fichiers du projet.",
    pages_one: "{{count}} page",
    pages_many: "{{count}} pages",
    pages_other: "{{count}} pages",
    fromChat: "depuis <chatLink>{{chat}}</chatLink>",
    fromUnnamedChat: "depuis <chatLink>un chat</chatLink>",
    removeFileLabel: "Retirer {{filename}} du projet",
    footer:
      "{{used}} fichiers sur {{max}}. Le modèle les lit et y effectue des recherches avec les outils de fichiers lorsqu’une question le nécessite.",
    toast: {
      limitTitle_one: "Un projet peut contenir jusqu’à {{count}} fichier",
      limitTitle_many: "Un projet peut contenir jusqu’à {{count}} fichiers",
      limitTitle_other: "Un projet peut contenir jusqu’à {{count}} fichiers",
      limitPartial_one: "Seul {{count}} fichier sélectionné a été ajouté.",
      limitPartial_many:
        "Seuls les {{count}} premiers fichiers sélectionnés ont été ajoutés.",
      limitPartial_other:
        "Seuls les {{count}} premiers fichiers sélectionnés ont été ajoutés.",
      limitFull: "Retirez un fichier pour en ajouter un autre.",
      addError: "Impossible d’ajouter {{filename}}",
      removeError: "Impossible de retirer {{filename}}",
    },
    errors: {
      addFallback: "Le fichier n’a pas été ajouté.",
      removeFallback: "Le fichier est toujours dans le projet.",
    },
    fallbackFile: "fichier",
  },
  instructions: {
    title: "Instructions",
    description: "Ajoutées à chaque chat de ce projet.",
    edit: "Modifier les instructions",
    add: "Ajouter des instructions",
    dialogTitle: "Instructions du projet",
    dialogDescription:
      "Indiquez au modèle comment répondre dans {{name}} : contexte, ton ou préférences à toujours respecter.",
    placeholder:
      "ex. Répondez toujours par des listes à puces concises. Considérez que le lecteur est un ingénieur senior.",
    unsavedChanges: "Modifications non enregistrées",
    toast: {
      saved: "Instructions enregistrées",
      saveError: "Impossible d’enregistrer les instructions",
    },
    errors: {
      saveFallback: "Les instructions du projet n’ont pas été modifiées.",
    },
  },
  model: {
    title: "Modèle par défaut",
    description: "Les nouveaux chats de ce projet démarrent avec ce modèle.",
    accountDefault: "Valeur par défaut du compte",
    noModels: "Aucun modèle configuré",
    unavailable:
      "Le modèle sélectionné est indisponible ; les nouveaux chats utilisent donc la valeur par défaut de votre compte.",
    toast: {
      changeError: "Impossible de changer le modèle par défaut",
    },
    errors: {
      changeFallback: "Veuillez réessayer.",
    },
  },
  saveToProject: {
    inProject: "Dans un projet",
    saveToProject: "Enregistrer dans un projet",
    inProjectTitle:
      "Dans {{project}}. Enregistrez à nouveau pour remplacer ou conserver les deux.",
    saveToProjectTitle: "Enregistrer dans {{project}}",
    conflictDialog: {
      title: "Remplacer {{filename}} ?",
      description:
        "<project>{{project}}</project> contient déjà un fichier portant ce nom. Le remplacer laisse les chats passés intacts ; conserver les deux donne un nom numéroté au nouveau fichier.",
      keepBoth: "Conserver les deux",
      replace: "Remplacer",
    },
    toast: {
      alreadyInProject: "Déjà dans {{project}}",
      savedToProject: "Enregistré dans {{project}}",
      openProject: "Ouvrir le projet",
      saveError: "Impossible d’enregistrer {{filename}}",
    },
    errors: {
      uploadFailed: "Échec de l’envoi ({{status}})",
      saveFallback: "Le fichier n’a pas été ajouté au projet.",
    },
  },
  mobile: {
    renamedToast: "Renommé",
    renameError: "Impossible de renommer le projet",
    changeModelError: "Impossible de changer le modèle par défaut",
    deleteError: "Impossible de supprimer le projet",
    notFound: "Projet introuvable",
    renameProjectLabel: "Renommer {{name}}",
    chatCount_one: "{{count}} chat",
    chatCount_many: "{{count}} chats",
    chatCount_other: "{{count}} chats",
    settingsHeading: "PARAMÈTRES",
    instructionsPlaceholderDetail:
      "Ajoutez le contexte que le modèle doit toujours respecter",
    accountDefaultWithModel: "Valeur par défaut du compte · {{model}}",
    chatsHeading: "CHATS",
    chatsHeadingCount: "CHATS · {{count}}",
    emptyChatsDescription:
      "Les chats ici partagent les instructions, les fichiers et le modèle par défaut de ce projet.",
    deleteDialogMessage:
      "{{name}} sera supprimé. Les chats qu’il contient rejoindront votre liste principale.",
    instructions: {
      saveError: "Impossible d’enregistrer les instructions",
      sheetSubtitle:
        "Ajoutées à chaque chat de {{name}} : contexte, ton ou préférences que le modèle doit toujours respecter.",
      saveLabel: "Enregistrer les instructions",
    },
    files: {
      heading: "FICHIERS",
      headingCount: "FICHIERS · {{count}} SUR {{max}}",
      imageNotAllowedTitle: "{{name}} est une image",
      imageNotAllowedMessage:
        "Les fichiers de projet sont des documents et du texte.",
      addError: "Impossible d’ajouter {{filename}}",
      removeError: "Impossible de retirer {{filename}}",
      retryLoadLabel: "Réessayer de charger les fichiers du projet",
      loadErrorTap:
        "Impossible de charger les fichiers. Touchez pour réessayer.",
      metaFromChat: " · depuis <chatLink>{{chat}}</chatLink>",
      metaFromUnnamedChat: " · depuis <chatLink>un chat</chatLink>",
      uploadingLabel: "Envoi de {{name}}",
      addFilesHint:
        "Documents de référence que le modèle peut lire dans tous les chats de ce projet",
      addFilesExistingDetail:
        "Le modèle les lit et y effectue des recherches lorsqu’une question le nécessite.",
      removeConfirmTitle: "Retirer du projet ?",
      removeConfirmMessage:
        "{{filename}} ne sera plus disponible pour les chats de ce projet. Les messages qui le contenaient en conservent une copie.",
    },
  },
};
