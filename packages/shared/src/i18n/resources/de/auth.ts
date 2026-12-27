export const auth = {
  fields: {
    name: "Name",
    email: "E-Mail",
    password: "Passwort",
  },
  actions: {
    signOut: "Abmelden",
    signingOut: "Wird abgemeldet…",
  },
  desktopServer: {
    connectedTo: "Verbunden mit <host>{{host}}</host>",
    changeServer: "Server wechseln",
  },
  login: {
    title: "Willkommen zurück",
    subtitle: "Melde dich an, um fortzufahren.",
    submit: "Anmelden",
    submitting: "Wird angemeldet…",
    failed: "Anmeldung fehlgeschlagen",
    failedWithStatus: "Anmeldung fehlgeschlagen ({{status}})",
    or: "oder",
    ssoContinue: "Weiter mit {{provider}}",
    ssoWaiting: "Warten auf {{provider}}…",
    ssoInBrowser:
      "Schließe die Anmeldung im Browser ab. Um neu zu beginnen, wähle „Weiter mit {{provider}}“.",
    forgotPassword: "Passwort vergessen?",
    recoveryAdmin:
      "Wende dich an deinen Serveradministrator, um dein Passwort zurückzusetzen. Ein anderer Administrator kann ebenfalls helfen, wenn du Administrator bist.",
    recoveryCli:
      "Wenn alle Administratoren ausgesperrt sind, kann der Serverinhaber <resetPassword>{{resetPassword}}</resetPassword> auf dem Server ausführen oder <resetTwoFactor>{{resetTwoFactor}}</resetTwoFactor> bei einem verlorenen Authenticator.",
  },
  signup: {
    title: "Erstes Konto erstellen",
    subtitle:
      "Dies wird das Administratorkonto. Danach ist die Registrierung geschlossen.",
    setupCode: "Einrichtungscode",
    setupCodeHint:
      "Verwende den Code aus deinem Installationsprogramm, führe overtchat status auf dem Server aus oder prüfe die Protokolle des App-Containers.",
    passwordHint: "Mindestens 8 Zeichen.",
    submit: "Konto erstellen",
    failedWithStatus: "Registrierung fehlgeschlagen ({{status}})",
  },
  sso: {
    errors: {
      signupDisabled:
        "Dein {{provider}}-Konto hat kein OvertChat-Konto auf diesem Server. Bitte deinen Administrator, dich hinzuzufügen.",
      accountNotLinked:
        "Dein {{provider}}-Konto konnte keinem OvertChat-Konto zugeordnet werden. Bitte deinen Administrator um Hilfe.",
      emailMissing:
        "{{provider}} hat deine E-Mail-Adresse nicht übermittelt, daher kann OvertChat dich nicht identifizieren. Bitte deinen Administrator, die Einrichtung zu prüfen.",
      banned:
        "Dein Konto auf diesem Server ist deaktiviert. Bitte deinen Administrator um Hilfe.",
      cancelled: "Die Anmeldung wurde abgebrochen.",
      expired: "Diese Anmeldung hat zu lange gedauert. Versuche es erneut.",
      generic:
        "Anmeldung mit {{provider}} fehlgeschlagen. Versuche es erneut und wende dich an deinen Administrator, wenn es weiterhin auftritt.",
    },
  },
  signInRequest: {
    title: "Meldest du dich hier an?",
    instruction: "Wähle die Zahl, die auf dem Anmeldebildschirm angezeigt wird.",
    choicesLabel: "Zahlenauswahl",
    deny: "Nein, ich bin es nicht",
    toast: {
      approvedTitle: "Anmeldung genehmigt",
      mismatchTitle: "Anmeldung blockiert",
      mismatchDescription:
        "Diese Zahl stimmte nicht. Wenn du dich anmelden wolltest, versuche es erneut; andernfalls ändere dein Passwort.",
      deniedTitle: "Anmeldung abgelehnt",
      deniedDescription: "Wenn du das nicht warst, ändere dein Passwort.",
      expiredTitle: "Diese Anfrage ist abgelaufen",
      errorTitle: "Anmeldeanfrage konnte nicht beantwortet werden",
      errorDescription: "Prüfe deine Verbindung und versuche es erneut.",
    },
  },
  twoFactor: {
    methods: {
      useAuthenticator: "Authenticator-App verwenden",
      useBackupCode: "Backup-Code verwenden",
      approveOnAnotherDevice: "Auf einem anderen Gerät genehmigen",
    },
    code: {
      title: "Zwei-Faktor-Authentifizierung",
      totpDescription: "Gib den 6-stelligen Code aus deiner Authenticator-App ein.",
      backupDescription:
        "Gib einen der Backup-Codes ein, die du bei der Einrichtung der Zwei-Faktor-Authentifizierung gespeichert hast.",
      totpLabel: "Authentifizierungscode",
      backupLabel: "Backup-Code",
      verify: "Bestätigen",
      verifying: "Wird bestätigt…",
      lostHelp:
        "Authenticator-App und Backup-Codes verloren? Bitte einen Serveradministrator, deine Zwei-Faktor-Authentifizierung zurückzusetzen.",
    },
    approval: {
      title: "Diese Anmeldung genehmigen",
      description:
        "Öffne OvertChat auf einem Smartphone oder Computer, auf dem du bereits angemeldet bist, und wähle diese Zahl.",
      sendNewRequest: "Neue Anfrage senden",
      sendingLabel: "Anfrage wird gesendet",
      numberLabel: "Zahl {{number}}",
      sending: "Anfrage wird gesendet…",
      verifying: "Genehmigt. Anmeldung läuft…",
      waiting: "Warten auf Genehmigung…",
      networkError:
        "Server nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.",
      ended: {
        denied: "Die Anmeldung wurde auf deinem anderen Gerät abgelehnt.",
        mismatch:
          "Die falsche Zahl wurde gewählt, daher wurde die Anmeldung blockiert.",
        expired:
          "Die Anfrage ist abgelaufen. Sende eine neue oder verwende eine andere Methode.",
      },
    },
    errors: {
      noApprovers:
        "Du bist auf keinem anderen Gerät angemeldet. Verwende stattdessen deine Authenticator-App.",
      tooManyRequests:
        "Zu viele Anmeldeanfragen. Warte ein paar Minuten oder verwende deine Authenticator-App.",
      invalidCode:
        "Dieser Code hat nicht funktioniert. Prüfe deine Authenticator-App und versuche es erneut.",
      invalidBackupCode:
        "Dieser Backup-Code hat nicht funktioniert oder wurde bereits verwendet.",
      expired: "Diese Anmeldung ist abgelaufen. Gib dein Passwort erneut ein.",
      tooManyAttempts: "Zu viele falsche Codes. Gib dein Passwort erneut ein.",
      temporarilyLocked:
        "Zu viele falsche Codes. Warte 15 Minuten und versuche es dann erneut.",
      fallback: "Der Code konnte nicht bestätigt werden. Versuche es erneut.",
    },
    required: {
      title: "Zwei-Faktor-Authentifizierung einrichten",
      description:
        "Dieser Server verlangt von Administratoren, sich zusätzlich zum Passwort mit einem Code aus einer Authenticator-App anzumelden.",
    },
    prompt: {
      title: "Schütze dein Konto",
      description:
        "Aktiviere die Zwei-Faktor-Authentifizierung, damit ein gestohlenes Passwort allein nicht ausreicht. Bei der Anmeldung brauchst du zusätzlich einen Code aus einer Authenticator-App auf deinem Smartphone. Die Einrichtung dauert etwa eine Minute.",
      setup: "Zwei-Faktor-Authentifizierung einrichten",
      settingsHint: "Du findest dies jederzeit unter Einstellungen → Sicherheit.",
    },
    setup: {
      confirmPassword: "Bestätige dein Passwort",
      checking: "Wird geprüft…",
      startFailed: "Zwei-Faktor-Einrichtung konnte nicht gestartet werden.",
      scanStep:
        "<lead>1. Scanne diesen Code</lead> mit einer Authenticator-App wie 1Password, Google Authenticator oder Authy.",
      qrLabel: "Einrichtungscode für Authenticator",
      manualKey:
        "Kannst du ihn nicht scannen? Gib stattdessen diesen Schlüssel ein: <key>{{key}}</key>",
      verifyStep: "2. Gib den angezeigten 6-stelligen Code ein",
      turnOn: "Zwei-Faktor-Authentifizierung aktivieren",
      backupCodesIntro:
        "Die Zwei-Faktor-Authentifizierung ist aktiv. Bewahre diese Backup-Codes sicher auf. Falls du keinen Zugriff mehr auf deine Authenticator-App hast, kannst du dich mit jedem Code einmal anmelden.",
    },
    backupCodes: {
      listLabel: "Backup-Codes",
      saved: "Ich habe sie gespeichert",
    },
  },
  mobile: {
    unexpectedSessionResponse:
      "Der Server hat nicht wie OvertChat geantwortet. Möglicherweise ist ein Proxy oder eine WLAN-Anmeldeseite im Weg.",
    login: {
      approvalDescription:
        "Öffne OvertChat auf einem Computer oder einem anderen Gerät, an dem du angemeldet bist, und wähle diese Zahl.",
      verifyFailed: "Der Code konnte nicht bestätigt werden.",
      recoveryAlertMessage:
        "Wende dich an deinen Serveradministrator, um dein Passwort zurückzusetzen. Ein anderer Administrator kann ebenfalls helfen, wenn du Administrator bist.\n\nWenn alle Administratoren ausgesperrt sind, kann der Serverinhaber overtchat reset-password auf dem Server ausführen oder overtchat reset-two-factor bei einem verlorenen Authenticator.",
      changeServerShort: "Ändern",
      serverLabel: "Server: {{origin}}",
    },
    requiredTwoFactor: {
      description:
        "Auf diesem Server benötigen Administratoren zusätzlich zum Passwort einen Code aus einer Authenticator-App. Richte die Zwei-Faktor-Authentifizierung im Browser ein und kehre dann zur App zurück.",
      setupOnWeb: "Im Web einrichten",
      doneSetup: "Einrichtung abgeschlossen",
    },
    signInRequest: {
      screenTitle: "Anmeldeanfrage",
      expiredBody:
        "Diese Anmeldeanfrage wurde bereits beantwortet oder ist abgelaufen.",
      footnote:
        "Wenn du nicht gerade versucht hast, dich anzumelden, kennt möglicherweise jemand dein Passwort.",
      loadError: "Anmeldeanfragen konnten nicht geladen werden.",
      answerError:
        "Die Anmeldeanfrage konnte nicht beantwortet werden. Versuche es erneut.",
    },
  },
} as const;
