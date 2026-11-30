import type { Translation } from "../../catalog";

export const users: Translation["users"] = {
  page: {
    title: "Utilisateurs",
    description:
      "Gérez les utilisateurs autorisés à se connecter à ce serveur.",
    addUser: "Ajouter un utilisateur",
  },
  list: {
    title: "Utilisateurs",
    configured_one: "{{count}} utilisateur configuré.",
    configured_many: "{{count}} utilisateurs configurés.",
    configured_other: "{{count}} utilisateurs configurés.",
    columns: {
      name: "Nom",
      email: "E-mail",
      role: "Rôle",
      twoFactor: "Authentification à deux facteurs",
      created: "Créé le",
      actions: "Actions",
    },
    roleForLabel: "Rôle de {{email}}",
    twoFactorOn: "Activée",
    twoFactorOff: "Désactivée",
    currentUser: "Utilisateur actuel",
    resetPassword: "Réinitialiser le mot de passe",
    resetTwoFactor: "Réinitialiser l’authentification à deux facteurs",
  },
  roles: {
    user: "Utilisateur",
    admin: "Administrateur",
  },
  toast: {
    deletedTitle: "Utilisateur supprimé",
    deleteErrorFallback: "Impossible de supprimer l’utilisateur.",
    adminGrantedTitle: "Accès administrateur accordé",
    adminRemovedTitle: "Accès administrateur retiré",
    roleChangeErrorFallback: "Impossible de modifier le rôle.",
    createdTitle: "Utilisateur créé",
    createErrorFallback: "Impossible de créer l’utilisateur",
    passwordResetTitle: "Mot de passe réinitialisé",
    passwordResetDescription:
      "Toutes les sessions de {{email}} ont été déconnectées.",
    twoFactorResetTitle: "Authentification à deux facteurs réinitialisée",
    twoFactorResetDescription:
      "{{email}} peut se connecter avec son mot de passe et configurer à nouveau l’authentification à deux facteurs.",
  },
  roleDialog: {
    grantTitle: "Accorder l’accès administrateur ?",
    removeTitle: "Retirer l’accès administrateur ?",
    grantDescription:
      "<email>{{email}}</email> pourra gérer les utilisateurs, les modèles et les espaces de travail d’agents, y compris exécuter du code et ouvrir des connexions SSH depuis ce serveur. Cet utilisateur sera déconnecté de tous les appareils.",
    removeDescription:
      "<email>{{email}}</email> perdra les fonctionnalités d’administration. Ses exécutions d’agents en cours s’arrêteront. Cet utilisateur sera déconnecté de tous les appareils.",
    makeAdmin: "Nommer administrateur",
    makeUser: "Passer en utilisateur",
  },
  deleteDialog: {
    title: "Supprimer l’utilisateur ?",
    description:
      "<email>{{email}}</email> ne pourra plus se connecter. Les chats et projets existants ne sont pas supprimés.",
  },
  addDialog: {
    ssoDescription:
      "Cet utilisateur se connecte avec {{provider}}, en utilisant cette adresse e-mail.",
    passwordDescription:
      "Communiquez le mot de passe par un autre canal. Cet utilisateur pourra le modifier plus tard.",
    passwordLabel: "Mot de passe",
    nameLabel: "Nom",
    emailLabel: "E-mail",
    roleLabel: "Rôle",
    roleAriaLabel: "Rôle",
  },
  resetPasswordDialog: {
    description:
      "Définissez un mot de passe de remplacement pour {{email}}. Cet utilisateur sera déconnecté de tous les appareils. Communiquez le mot de passe en privé; elle pourra le modifier dans les paramètres de sécurité.",
    currentPasswordLabel: "Votre mot de passe actuel",
    replacementPasswordLabel: "Mot de passe de remplacement",
    confirmPasswordLabel: "Confirmer le mot de passe de remplacement",
    mismatchError: "Les mots de passe de remplacement ne correspondent pas.",
    errorFallback: "Impossible de réinitialiser le mot de passe.",
    networkError:
      "Impossible de réinitialiser le mot de passe. Vérifiez votre connexion et réessayez.",
    resetting: "Réinitialisation…",
    title: "Réinitialiser le mot de passe",
    submit: "Réinitialiser le mot de passe",
  },
  resetTwoFactorDialog: {
    description:
      "Supprimez l’application d’authentification et les codes de secours de {{email}}, par exemple après la perte de son téléphone. Cet utilisateur sera déconnecté de tous les appareils et pourra configurer à nouveau l’authentification à deux facteurs dans les paramètres de sécurité.",
    errorFallback:
      "Impossible de réinitialiser l’authentification à deux facteurs.",
    networkError:
      "Impossible de réinitialiser l’authentification à deux facteurs. Vérifiez votre connexion et réessayez.",
    title: "Réinitialiser l’authentification à deux facteurs",
    submit: "Réinitialiser l’authentification à deux facteurs",
    currentPasswordLabel: "Votre mot de passe actuel",
    resetting: "Réinitialisation…",
  },
  mobile: {
    roles: {
      administrator: "Administrateur",
    },
    list: {
      searchLabel: "Rechercher des utilisateurs",
      emptyTitle: "Aucun utilisateur correspondant",
      emptyDetail: "Essayez un autre nom ou une autre adresse e-mail.",
    },
    detail: {
      fallbackTitle: "Utilisateur",
      notFound: "Cet utilisateur n’existe plus.",
      roleSelfAdmin: "Administrateur · Vous",
      selfPasswordHint:
        "Modifiez votre propre mot de passe dans les paramètres de sécurité.",
      accountSection: "Compte",
      createdLabel: "Créé le",
      roleLabel: "Rôle",
    },
    create: {
      passwordDescription:
        "Communiquez le mot de passe initial en privé. Cet utilisateur pourra le modifier dans les paramètres de sécurité.",
      initialPasswordLabel: "Mot de passe initial",
      submit: "Créer l’utilisateur",
      backToUsers: "Retour aux utilisateurs",
      errors: {
        nameAndEmailRequired: "Saisissez un nom et une adresse e-mail.",
        invalidPasswordLength:
          "Utilisez un mot de passe initial de 8 à 128 caractères.",
        createFailed: "Impossible de créer l’utilisateur.",
      },
      created: "Utilisateur créé",
    },
    roleDialog: {
      grantMessage:
        "{{email}} pourra gérer ce serveur, les utilisateurs et les agents de programmation. Cet utilisateur sera déconnecté de tous les appareils.",
      removeMessage:
        "{{email}} perdra les fonctionnalités d’administration, ses exécutions d’agents en cours s’arrêteront et cet utilisateur sera déconnecté de tous les appareils.",
      confirm: "Changer le rôle",
      updated: "Rôle mis à jour",
    },
    resetPassword: {
      description:
        "Cela déconnecte l’utilisateur de tous les appareils. Communiquez le mot de passe de remplacement en privé.",
      submit: "Réinitialiser le mot de passe de l’utilisateur",
      errors: {
        invalidLength: "Utilisez un mot de passe de 8 à 128 caractères.",
        mismatch: "Les mots de passe de remplacement ne correspondent pas.",
        failed: "Impossible de réinitialiser le mot de passe.",
        currentRequired: "Saisissez votre mot de passe actuel.",
      },
    },
    deleteDialog: {
      action: "Supprimer l’utilisateur",
      message:
        "{{email}} ne pourra plus se connecter. Les chats et projets existants ne sont pas supprimés.",
      failed: "Impossible de supprimer l’utilisateur.",
    },
  },
};
