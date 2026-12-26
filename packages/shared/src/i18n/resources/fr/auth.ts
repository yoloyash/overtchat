import type { Translation } from "../../catalog";

export const auth: Translation["auth"] = {
  fields: {
    name: "Nom",
    email: "E-mail",
    password: "Mot de passe",
  },
  actions: {
    signOut: "Se déconnecter",
    signingOut: "Déconnexion…",
  },
  desktopServer: {
    connectedTo: "Connecté à <host>{{host}}</host>",
    changeServer: "Changer de serveur",
  },
  login: {
    title: "Bon retour parmi nous",
    subtitle: "Connectez-vous pour continuer.",
    submit: "Se connecter",
    submitting: "Connexion…",
    failed: "Échec de la connexion",
    failedWithStatus: "Échec de la connexion ({{status}})",
    or: "ou",
    ssoContinue: "Continuer avec {{provider}}",
    ssoWaiting: "En attente de {{provider}}…",
    ssoInBrowser:
      "Terminez la connexion dans votre navigateur. Pour recommencer, choisissez Continuer avec {{provider}}.",
    forgotPassword: "Mot de passe oublié ?",
    recoveryAdmin:
      "Contactez l’administrateur de votre serveur pour réinitialiser votre mot de passe. Si vous êtes administrateur, un autre administrateur peut également vous aider.",
    recoveryCli:
      "Si tous les administrateurs sont bloqués, le propriétaire du serveur peut exécuter <resetPassword>{{resetPassword}}</resetPassword> sur le serveur, ou <resetTwoFactor>{{resetTwoFactor}}</resetTwoFactor> en cas de perte de l’application d’authentification.",
  },
  signup: {
    title: "Créer le premier compte",
    subtitle:
      "Ce compte devient le compte administrateur. Les inscriptions ferment ensuite.",
    setupCode: "Code d’installation",
    setupCodeHint:
      "Utilisez le code fourni par l’installateur, exécutez overtchat status sur le serveur ou consultez les journaux du conteneur de l’application.",
    passwordHint: "Au moins 8 caractères.",
    submit: "Créer le compte",
    failedWithStatus: "Échec de l’inscription ({{status}})",
  },
  sso: {
    errors: {
      signupDisabled:
        "Votre compte {{provider}} n’a pas de compte OvertChat sur ce serveur. Demandez à votre administrateur de vous ajouter.",
      accountNotLinked:
        "Votre compte {{provider}} n’a pas pu être associé à votre compte OvertChat. Demandez de l’aide à votre administrateur.",
      emailMissing:
        "{{provider}} n’a pas partagé votre adresse e-mail, OvertChat ne peut donc pas vous identifier. Demandez à votre administrateur de vérifier sa configuration.",
      banned:
        "Votre compte sur ce serveur est désactivé. Demandez de l’aide à votre administrateur.",
      cancelled: "La connexion a été annulée.",
      expired: "Cette connexion a pris trop de temps. Réessayez.",
      generic:
        "Impossible de se connecter avec {{provider}}. Réessayez et demandez à votre administrateur si le problème persiste.",
    },
  },
  signInRequest: {
    title: "Est-ce bien vous qui vous connectez ?",
    instruction: "Choisissez le numéro affiché sur l’écran de connexion.",
    choicesLabel: "Choix du numéro",
    deny: "Non, ce n’est pas moi",
    toast: {
      approvedTitle: "Connexion approuvée",
      mismatchTitle: "Connexion bloquée",
      mismatchDescription:
        "Ce numéro ne correspondait pas. Si vous tentiez de vous connecter, réessayez ; sinon, changez votre mot de passe.",
      deniedTitle: "Connexion refusée",
      deniedDescription: "Si ce n’était pas vous, changez votre mot de passe.",
      expiredTitle: "Cette demande a expiré",
      errorTitle: "Impossible de répondre à la demande de connexion",
      errorDescription: "Vérifiez votre connexion et réessayez.",
    },
  },
  twoFactor: {
    methods: {
      useAuthenticator: "Utiliser votre application d’authentification",
      useBackupCode: "Utiliser un code de secours",
      approveOnAnotherDevice: "Approuver sur un autre appareil",
    },
    code: {
      title: "Authentification à deux facteurs",
      totpDescription:
        "Saisissez le code à 6 chiffres de votre application d’authentification.",
      backupDescription:
        "Saisissez l’un des codes de secours enregistrés lors de la configuration de l’authentification à deux facteurs.",
      totpLabel: "Code d’authentification",
      backupLabel: "Code de secours",
      verify: "Vérifier",
      verifying: "Vérification…",
      lostHelp:
        "Vous avez perdu votre application d’authentification et vos codes de secours ? Demandez à un administrateur du serveur de réinitialiser l’authentification à deux facteurs.",
    },
    approval: {
      title: "Approuver cette connexion",
      description:
        "Ouvrez OvertChat sur un téléphone ou un ordinateur où vous êtes connecté, puis choisissez ce numéro.",
      sendNewRequest: "Envoyer une nouvelle demande",
      sendingLabel: "Envoi de la demande",
      numberLabel: "Numéro {{number}}",
      sending: "Envoi de la demande…",
      verifying: "Approuvé. Connexion…",
      waiting: "En attente d’approbation…",
      networkError:
        "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.",
      ended: {
        denied: "La connexion a été refusée sur votre autre appareil.",
        mismatch:
          "Le mauvais numéro a été choisi ; la connexion a donc été bloquée.",
        expired:
          "La demande a expiré. Envoyez-en une nouvelle ou utilisez une autre méthode.",
      },
    },
    errors: {
      noApprovers:
        "Vous n’êtes connecté sur aucun autre appareil. Utilisez plutôt votre application d’authentification.",
      tooManyRequests:
        "Trop de demandes de connexion. Attendez quelques minutes ou utilisez votre application d’authentification.",
      invalidCode:
        "Ce code n’a pas fonctionné. Vérifiez votre application d’authentification et réessayez.",
      invalidBackupCode:
        "Ce code de secours n’a pas fonctionné ou a déjà été utilisé.",
      expired:
        "Cette connexion a expiré. Saisissez à nouveau votre mot de passe.",
      tooManyAttempts:
        "Trop de codes erronés. Saisissez à nouveau votre mot de passe.",
      temporarilyLocked:
        "Trop de codes erronés. Attendez 15 minutes, puis réessayez.",
      fallback: "Impossible de vérifier le code. Réessayez.",
    },
    required: {
      title: "Configurer l’authentification à deux facteurs",
      description:
        "Ce serveur exige que les administrateurs se connectent avec un code généré par une application d’authentification, en plus de leur mot de passe.",
    },
    prompt: {
      title: "Protégez votre compte",
      description:
        "Activez l’authentification à deux facteurs pour qu’un mot de passe volé ne suffise pas. La connexion demandera aussi un code généré par une application d’authentification sur votre téléphone. Cela prend environ une minute.",
      setup: "Configurer l’authentification à deux facteurs",
      settingsHint:
        "Vous pouvez toujours la retrouver dans Paramètres → Sécurité.",
    },
    setup: {
      confirmPassword: "Confirmez votre mot de passe",
      checking: "Vérification…",
      startFailed:
        "Impossible de démarrer la configuration de l’authentification à deux facteurs.",
      scanStep:
        "<lead>1. Scannez ce code</lead> avec une application d’authentification telle que 1Password, Google Authenticator ou Authy.",
      qrLabel: "Code de configuration de l’application d’authentification",
      manualKey:
        "Impossible de le scanner ? Saisissez plutôt cette clé : <key>{{key}}</key>",
      verifyStep: "2. Saisissez le code à 6 chiffres affiché",
      turnOn: "Activer l’authentification à deux facteurs",
      backupCodesIntro:
        "L’authentification à deux facteurs est activée. Conservez ces codes de secours en lieu sûr. Chacun vous connecte une fois si vous perdez votre application d’authentification.",
    },
    backupCodes: {
      listLabel: "Codes de secours",
      saved: "Je les ai enregistrés",
    },
  },
  mobile: {
    unexpectedSessionResponse:
      "Le serveur n’a pas répondu comme OvertChat. Un proxy ou une page de connexion Wi-Fi est peut-être en cause.",
    login: {
      approvalDescription:
        "Ouvrez OvertChat sur un ordinateur ou un autre appareil où vous êtes connecté, puis choisissez ce numéro.",
      verifyFailed: "Impossible de vérifier le code.",
      recoveryAlertMessage:
        "Contactez l’administrateur de votre serveur pour réinitialiser votre mot de passe. Un autre administrateur peut aussi vous aider si vous êtes administrateur.\n\nSi tous les administrateurs sont bloqués, le propriétaire du serveur peut exécuter overtchat reset-password sur le serveur, ou overtchat reset-two-factor en cas de perte de l’application d’authentification.",
      changeServerShort: "Changer",
      serverLabel: "Serveur : {{origin}}",
    },
    requiredTwoFactor: {
      description:
        "Ce serveur exige que les administrateurs se connectent avec un code généré par une application d’authentification, en plus de leur mot de passe. Configurez-la sur le web, puis revenez.",
      setupOnWeb: "Configurer sur le web",
      doneSetup: "Je l’ai configurée",
    },
    signInRequest: {
      screenTitle: "Demande de connexion",
      expiredBody:
        "Cette demande de connexion n’est plus en attente. Elle a reçu une réponse ou a expiré.",
      footnote:
        "Si vous ne venez pas de tenter de vous connecter, quelqu’un connaît peut-être votre mot de passe.",
      loadError: "Impossible de charger les demandes de connexion.",
      answerError:
        "Impossible de répondre à la demande de connexion. Réessayez.",
    },
  },
};
