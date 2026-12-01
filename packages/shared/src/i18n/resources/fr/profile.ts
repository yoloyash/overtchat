import type { Translation } from "../../catalog";

export const profile: Translation["profile"] = {
  title: "Profil",
  description:
    "Choisissez la façon dont vous apparaissez aux autres utilisateurs de ce serveur.",
  viewActivity: "Voir votre activité",
  identity: {
    title: "Identité",
    description:
      "Votre profil est visible dans le classement et sur les pages d’activité.",
  },
  preview: {
    title: "Aperçu",
    description: "Mis à jour au fil de vos modifications.",
    subtitle: "Activité",
  },
  displayName: {
    title: "Nom affiché",
    description: "Utilisez le nom par lequel les gens vous reconnaissent.",
  },
  avatarUrl: {
    title: "URL de l’avatar",
    description: "Facultatif. Utilisez un lien direct vers une image.",
  },
  updated: "Profil mis à jour",
  save: "Enregistrer le profil",
  errors: {
    nameRequired: "Le nom affiché est obligatoire.",
    invalidAvatarUrl:
      "L’URL de l’avatar doit commencer par http:// ou https://.",
    updateFailed: "Impossible de mettre à jour le profil.",
  },
  mobile: {
    identityDescription: "Visible par les utilisateurs de ce serveur.",
    avatarUrlHint: "Lien direct facultatif vers une image.",
    saved: "Profil enregistré",
    errors: {
      nameRequired: "Saisissez un nom affiché.",
      invalidAvatarUrl: "Utilisez une URL d’image HTTP ou HTTPS.",
      saveFailed: "Impossible d’enregistrer votre profil.",
    },
  },
};
