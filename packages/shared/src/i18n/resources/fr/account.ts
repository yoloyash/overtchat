import type { Translation } from "../../catalog";

export const account: Translation["account"] = {
  title: "Sécurité",
  signedInAs: "Connexion en tant que <email>{{email}}</email>.",
  sso: {
    title: "Connexion",
    descriptionWithProvider:
      "Vous vous connectez avec {{provider}}. Votre mot de passe et votre sécurité y sont gérés.",
    descriptionDefault:
      "Vous vous connectez avec votre fournisseur d’identité. Votre mot de passe et votre sécurité y sont gérés.",
  },
  password: {
    title: "Mot de passe",
    description:
      "La modification de votre mot de passe vous déconnectera de toutes vos autres sessions.",
    currentLabel: "Mot de passe actuel",
    newLabel: "Nouveau mot de passe",
    newDescription: "Utilisez au moins 8 caractères.",
    updated: "Mot de passe mis à jour",
    submit: "Modifier le mot de passe",
    changeFailed: "Impossible de modifier le mot de passe",
  },
  twoFactor: {
    title: "Authentification à deux facteurs",
    descriptionRequired:
      "Les administrateurs de ce serveur doivent utiliser l’authentification à deux facteurs.",
    descriptionRecommended:
      "Recommandé. Après votre mot de passe, la connexion demande aussi un code généré par une application d’authentification.",
    statusTitle: "Statut",
    loadError:
      "Impossible de charger l’état de l’authentification à deux facteurs.",
    backupCodesIntro:
      "Vos anciens codes de secours ne fonctionnent plus. Conservez ceux-ci en lieu sûr.",
    authenticatorTitle: "Application d’authentification",
    enabledDescription:
      "Activée. Lorsque vous vous connectez depuis un nouvel appareil, vous pouvez aussi l’approuver depuis un appareil déjà connecté. Conservez vos codes de secours en lieu sûr au cas où vous perdriez votre appareil.",
    newBackupCodes: "Nouveaux codes de secours",
    turnOff: "Désactiver",
    enabledToast: "L’authentification à deux facteurs est activée",
    off: "Désactivée",
    setUp: "Configurer",
    disabledToast: "L’authentification à deux facteurs est désactivée",
    confirm: {
      passwordLabel: "Votre mot de passe",
      backupCodes: {
        title: "Nouveaux codes de secours",
        description: "Vos codes de secours actuels cesseront de fonctionner.",
        submit: "Créer de nouveaux codes",
        pending: "Création…",
        error: "Impossible de créer les codes de secours.",
      },
      disable: {
        title: "Désactiver l’authentification à deux facteurs",
        description:
          "La connexion ne demandera plus que votre mot de passe. L’entrée de votre application d’authentification et vos codes de secours ne fonctionneront plus.",
        submit: "Désactiver",
        pending: "Désactivation…",
        error: "Impossible de désactiver l’authentification à deux facteurs.",
      },
    },
  },
  mobile: {
    sso: {
      defaultProvider: "votre fournisseur d’identité",
      description:
        "Votre mot de passe et la protection de votre connexion y sont gérés.",
      signedInWith: "Vous vous connectez avec",
    },
    password: {
      newHint: "Utilisez entre 8 et 128 caractères.",
      confirmLabel: "Confirmer le nouveau mot de passe",
      errors: {
        currentRequired: "Saisissez votre mot de passe actuel.",
        invalidLength:
          "Utilisez entre 8 et 128 caractères pour votre nouveau mot de passe.",
        mismatch: "Les nouveaux mots de passe ne correspondent pas.",
        changeFailed: "Impossible de modifier le mot de passe.",
      },
    },
    twoFactor: {
      on: "Activée",
      manageTitle: "Gérer l’authentification à deux facteurs",
      manageDetail:
        "Configurez ou désactivez une application d’authentification dans votre navigateur.",
    },
    emailLabel: "E-mail",
  },
};
