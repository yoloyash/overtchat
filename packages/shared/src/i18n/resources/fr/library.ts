import type { Translation } from "../../catalog";

export const library: Translation["library"] = {
  browser: {
    search: "Rechercher dans la bibliothèque",
    viewLabel: "Vue de la bibliothèque",
    listView: "Vue en liste",
    gridView: "Vue en grille",
    loading: "Chargement de la bibliothèque…",
    loadError: "Impossible de charger votre bibliothèque.",
    refreshError: "Impossible d’actualiser votre bibliothèque.",
    emptySearchTitle: "Aucun fichier correspondant",
    emptyTitle: "Votre bibliothèque est vide",
    emptySearchDescription: "Essayez un autre nom de fichier.",
    emptyDescription:
      "Les fichiers joints aux chats enregistrés apparaissent ici, prêts à être réutilisés.",
    filesLabel: "Fichiers de la bibliothèque",
    alreadyAttached: "Déjà joint",
    openFile: "Ouvrir {{filename}}",
    loadMore: "Charger plus",
  },
  picker: {
    title: "Ajouter depuis la bibliothèque",
    closeLabel: "Fermer la bibliothèque",
    description: "Choisissez des fichiers parmi vos chats enregistrés.",
    selectedCount_one: "{{count}} sélectionné",
    selectedCount_many: "{{count}} sélectionnés",
    selectedCount_other: "{{count}} sélectionnés",
    addFilesEmpty: "Ajouter des fichiers",
    addFiles_one: "Ajouter {{count}} fichier",
    addFiles_many: "Ajouter {{count}} fichiers",
    addFiles_other: "Ajouter {{count}} fichiers",
  },
};
