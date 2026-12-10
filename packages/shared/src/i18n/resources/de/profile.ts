export const profile = {
  title: "Profil",
  description: "Lege fest, wie dein Profil anderen Personen auf diesem Server angezeigt wird.",
  viewActivity: "Aktivitätsprofil ansehen",
  identity: {
    title: "Identität",
    description:
      "Dein Profil ist in der Rangliste und auf den Aktivitätsseiten sichtbar.",
  },
  preview: {
    title: "Vorschau",
    description: "Wird während der Bearbeitung aktualisiert.",
    subtitle: "Aktivitätsprofil",
  },
  displayName: {
    title: "Anzeigename",
    description: "Wähle einen Namen, an dem dich andere erkennen.",
  },
  avatarUrl: {
    title: "Avatar-URL",
    description: "Optional. Verwende einen direkten Link zu einem Bild.",
  },
  updated: "Profil aktualisiert",
  save: "Profil speichern",
  errors: {
    nameRequired: "Anzeigename ist erforderlich.",
    invalidAvatarUrl:
      "Die Avatar-URL muss mit http:// oder https:// beginnen.",
    updateFailed: "Profil konnte nicht aktualisiert werden.",
  },
  mobile: {
    identityDescription: "Sichtbar für Personen auf diesem Server.",
    avatarUrlHint: "Optionaler direkter Link zu einem Bild.",
    saved: "Profil gespeichert",
    errors: {
      nameRequired: "Gib einen Anzeigenamen ein.",
      invalidAvatarUrl: "Verwende eine HTTP- oder HTTPS-Bild-URL.",
      saveFailed: "Dein Profil konnte nicht gespeichert werden.",
    },
  },
} as const;
