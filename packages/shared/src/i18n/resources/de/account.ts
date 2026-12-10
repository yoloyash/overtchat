export const account = {
  title: "Sicherheit",
  signedInAs: "Angemeldet als <email>{{email}}</email>.",
  sso: {
    title: "Anmeldung",
    descriptionWithProvider:
      "Du meldest dich mit {{provider}} an. Dein Passwort und dein Anmeldeschutz werden dort verwaltet.",
    descriptionDefault:
      "Du meldest dich bei deinem Identitätsanbieter an. Dein Passwort und dein Anmeldeschutz werden dort verwaltet.",
  },
  password: {
    title: "Passwort",
    description:
      "Wenn du dein Passwort änderst, wirst du aus allen anderen Sitzungen abgemeldet.",
    currentLabel: "Aktuelles Passwort",
    newLabel: "Neues Passwort",
    newDescription: "Verwende mindestens 8 Zeichen.",
    updated: "Passwort aktualisiert",
    submit: "Passwort ändern",
    changeFailed: "Passwort konnte nicht geändert werden",
  },
  twoFactor: {
    title: "Zwei-Faktor-Authentifizierung",
    descriptionRequired:
      "Administratoren auf diesem Server müssen die Zwei-Faktor-Authentifizierung verwenden.",
    descriptionRecommended:
      "Empfohlen. Bei der Anmeldung brauchst du zusätzlich zum Passwort einen Code aus einer Authenticator-App.",
    statusTitle: "Status",
    loadError: "Zwei-Faktor-Status konnte nicht geladen werden.",
    backupCodesIntro:
      "Deine alten Backup-Codes funktionieren nicht mehr. Bewahre die neuen Codes sicher auf.",
    authenticatorTitle: "Authenticator-App",
    enabledDescription:
      "Aktiv. Du kannst eine neue Anmeldung auch auf einem Gerät bestätigen, auf dem du bereits angemeldet bist. Bewahre deine Backup-Codes sicher auf, falls du dein Gerät verlierst.",
    newBackupCodes: "Neue Backup-Codes",
    turnOff: "Deaktivieren",
    enabledToast: "Zwei-Faktor-Authentifizierung ist aktiviert",
    off: "Aus",
    setUp: "Einrichten",
    disabledToast: "Zwei-Faktor-Authentifizierung ist deaktiviert",
    confirm: {
      passwordLabel: "Dein Passwort",
      backupCodes: {
        title: "Neue Backup-Codes",
        description: "Deine aktuellen Backup-Codes funktionieren danach nicht mehr.",
        submit: "Neue Codes erstellen",
        pending: "Wird erstellt…",
        error: "Backup-Codes konnten nicht erstellt werden.",
      },
      disable: {
        title: "Zwei-Faktor-Authentifizierung deaktivieren",
        description:
          "Du brauchst für die Anmeldung nur noch dein Passwort. Der Eintrag in deiner Authenticator-App und deine Backup-Codes werden ungültig.",
        submit: "Deaktivieren",
        pending: "Wird deaktiviert…",
        error: "Zwei-Faktor-Authentifizierung konnte nicht deaktiviert werden.",
      },
    },
  },
  mobile: {
    sso: {
      defaultProvider: "dein Identitätsanbieter",
      description: "Dein Passwort und dein Anmeldeschutz werden dort verwaltet.",
      signedInWith: "Du meldest dich an mit",
    },
    password: {
      newHint: "Verwende 8–128 Zeichen.",
      confirmLabel: "Neues Passwort bestätigen",
      errors: {
        currentRequired: "Gib dein aktuelles Passwort ein.",
        invalidLength: "Verwende für dein neues Passwort 8–128 Zeichen.",
        mismatch: "Die neuen Passwörter stimmen nicht überein.",
        changeFailed: "Passwort konnte nicht geändert werden.",
      },
    },
    twoFactor: {
      on: "An",
      manageTitle: "Zwei-Faktor-Authentifizierung verwalten",
      manageDetail:
        "Richte eine Authenticator-App in deinem Browser ein oder deaktiviere sie.",
    },
    emailLabel: "E-Mail",
  },
} as const;
