export const users = {
  page: {
    title: "Benutzer",
    description: "Verwalte, wer sich auf diesem Server anmelden darf.",
    addUser: "Benutzer hinzufügen",
  },
  list: {
    title: "Personen",
    configured_one: "{{count}} Benutzer konfiguriert.",
    configured_other: "{{count}} Benutzer konfiguriert.",
    columns: {
      name: "Name",
      email: "E-Mail",
      role: "Rolle",
      twoFactor: "Zwei-Faktor",
      created: "Erstellt",
      actions: "Aktionen",
    },
    roleForLabel: "Rolle für {{email}}",
    twoFactorOn: "An",
    twoFactorOff: "Aus",
    currentUser: "Aktueller Benutzer",
    resetPassword: "Passwort zurücksetzen",
    resetTwoFactor: "Zwei-Faktor-Authentifizierung zurücksetzen",
  },
  roles: {
    user: "Benutzer",
    admin: "Administrator",
  },
  toast: {
    deletedTitle: "Benutzer gelöscht",
    deleteErrorFallback: "Benutzer konnte nicht gelöscht werden.",
    adminGrantedTitle: "Administratorzugriff gewährt",
    adminRemovedTitle: "Administratorzugriff entzogen",
    roleChangeErrorFallback: "Die Rolle konnte nicht geändert werden.",
    createdTitle: "Benutzer erstellt",
    createErrorFallback: "Benutzer konnte nicht erstellt werden",
    passwordResetTitle: "Passwort zurückgesetzt",
    passwordResetDescription: "{{email}} wurde auf allen Geräten abgemeldet.",
    twoFactorResetTitle: "Zwei-Faktor-Authentifizierung zurückgesetzt",
    twoFactorResetDescription:
      "{{email}} kann sich mit dem Passwort anmelden und die Zwei-Faktor-Authentifizierung erneut einrichten.",
  },
  roleDialog: {
    grantTitle: "Administratorzugriff gewähren?",
    removeTitle: "Administratorzugriff entziehen?",
    grantDescription:
      "<email>{{email}}</email> kann Benutzer, Modelle und Agenten-Arbeitsbereiche verwalten, auf diesem Server Code ausführen und von dort SSH-Verbindungen öffnen. Die Person wird auf allen Geräten abgemeldet.",
    removeDescription:
      "<email>{{email}}</email> verliert die Administratorfunktionen. Aktive Agentenläufe werden beendet. Die Person wird auf allen Geräten abgemeldet.",
    makeAdmin: "Zum Administrator machen",
    makeUser: "Zum Benutzer machen",
  },
  deleteDialog: {
    title: "Benutzer löschen?",
    description:
      "<email>{{email}}</email> kann sich nicht mehr anmelden. Vorhandene Chats und Projekte werden nicht gelöscht.",
  },
  addDialog: {
    ssoDescription: "Anmeldung mit {{provider}} über diese E-Mail-Adresse.",
    passwordDescription:
      "Teile das Passwort auf einem anderen Weg mit. Die Person kann es später ändern.",
    passwordLabel: "Passwort",
    nameLabel: "Name",
    emailLabel: "E-Mail",
    roleLabel: "Rolle",
    roleAriaLabel: "Rolle",
  },
  resetPasswordDialog: {
    description:
      "Lege ein Ersatzpasswort für {{email}} fest. Die Person wird auf allen Geräten abgemeldet. Teile das Passwort privat mit; es kann in den Sicherheitseinstellungen geändert werden.",
    currentPasswordLabel: "Dein aktuelles Passwort",
    replacementPasswordLabel: "Ersatzpasswort",
    confirmPasswordLabel: "Ersatzpasswort bestätigen",
    mismatchError: "Die Ersatzpasswörter stimmen nicht überein.",
    errorFallback: "Passwort konnte nicht zurückgesetzt werden.",
    networkError:
      "Das Passwort konnte nicht zurückgesetzt werden. Prüfe deine Verbindung und versuche es erneut.",
    resetting: "Wird zurückgesetzt…",
    title: "Passwort zurücksetzen",
    submit: "Passwort zurücksetzen",
  },
  resetTwoFactorDialog: {
    description:
      "Entferne die Verknüpfung zur Authenticator-App und die Backup-Codes von {{email}}, etwa wenn das Smartphone verloren gegangen ist. Die Person wird auf allen Geräten abgemeldet und kann die Zwei-Faktor-Authentifizierung in den Sicherheitseinstellungen erneut einrichten.",
    errorFallback: "Die Zwei-Faktor-Authentifizierung konnte nicht zurückgesetzt werden.",
    networkError:
      "Die Zwei-Faktor-Authentifizierung konnte nicht zurückgesetzt werden. Prüfe deine Verbindung und versuche es erneut.",
    title: "Zwei-Faktor-Authentifizierung zurücksetzen",
    submit: "Zwei-Faktor-Authentifizierung zurücksetzen",
    currentPasswordLabel: "Dein aktuelles Passwort",
    resetting: "Wird zurückgesetzt…",
  },
  mobile: {
    roles: {
      administrator: "Administrator",
    },
    list: {
      searchLabel: "Personen durchsuchen",
      emptyTitle: "Keine passenden Personen",
      emptyDetail: "Versuche einen anderen Namen oder eine andere E-Mail-Adresse.",
    },
    detail: {
      fallbackTitle: "Benutzer",
      notFound: "Benutzer existiert nicht mehr.",
      roleSelfAdmin: "Administrator · Du",
      selfPasswordHint:
        "Ändere dein eigenes Passwort in den Sicherheitseinstellungen.",
      accountSection: "Konto",
      createdLabel: "Erstellt",
      roleLabel: "Rolle",
    },
    create: {
      passwordDescription:
        "Teile das Anfangspasswort privat mit. Es kann in den Sicherheitseinstellungen geändert werden.",
      initialPasswordLabel: "Anfangspasswort",
      submit: "Benutzer erstellen",
      backToUsers: "Zurück zu den Benutzern",
      errors: {
        nameAndEmailRequired: "Gib einen Namen und eine E-Mail-Adresse ein.",
        invalidPasswordLength:
          "Verwende ein Anfangspasswort mit 8–128 Zeichen.",
        createFailed: "Benutzer konnte nicht erstellt werden.",
      },
      created: "Benutzer erstellt",
    },
    roleDialog: {
      grantMessage:
        "{{email}} kann diesen Server, Benutzer und Coding-Agenten verwalten. Die Person wird auf allen Geräten abgemeldet.",
      removeMessage:
        "{{email}} verliert die Administratorfunktionen, aktive Agentenläufe werden beendet, und die Person wird auf allen Geräten abgemeldet.",
      confirm: "Rolle ändern",
      updated: "Rolle aktualisiert",
    },
    resetPassword: {
      description:
        "Dadurch wird der Benutzer auf allen Geräten abgemeldet. Teile das Ersatzpasswort privat mit.",
      submit: "Benutzerpasswort zurücksetzen",
      errors: {
        invalidLength: "Verwende ein Passwort mit 8–128 Zeichen.",
        mismatch: "Die Ersatzpasswörter stimmen nicht überein.",
        failed: "Passwort konnte nicht zurückgesetzt werden.",
        currentRequired: "Gib dein aktuelles Passwort ein.",
      },
    },
    deleteDialog: {
      action: "Benutzer löschen",
      message:
        "{{email}} kann sich nicht mehr anmelden. Vorhandene Chats und Projekte werden nicht gelöscht.",
      failed: "Benutzer konnte nicht gelöscht werden.",
    },
  },
} as const;
