import type { Translation } from "../../catalog";

export const models: Translation["models"] = {
  page: {
    title: "Modèles",
    description:
      "Gérez les modèles de chat, d’image et de tâches en arrière-plan. Un seul modèle d’image peut être activé à la fois.",
    addModel: "Ajouter un modèle",
    searchPlaceholder: "Rechercher des modèles",
    configuredCount: "Configurés : {{count}}",
    empty: "Aucun modèle configuré.",
    addFirstModel: "Ajouter votre premier modèle",
    noMatches: "Aucun modèle ne correspond à <query>{{query}}</query>.",
    reorderClearSearch:
      "Effacez la recherche pour modifier l’ordre des modèles.",
    reorderHint:
      "Utilisez les flèches pour définir l’ordre des modèles pour tout le monde.",
    searchLabel: "Rechercher des modèles",
  },
  backgroundTasks: {
    title: "Tâches en arrière-plan",
    description:
      "Choisissez le modèle utilisé pour les tâches en arrière-plan, comme la génération des titres de chat.",
    taskModelTitle: "Modèle de tâches",
    taskModelDescription:
      "Utilisé pour générer les titres des chats. Un modèle rapide, économique et sans raisonnement convient le mieux.",
    sameAsChatModel: "Identique au modèle de chat",
    notInChat: "Absent des chats",
  },
  routing: {
    title: "Routage automatique",
    description:
      "Un chat en Auto utilise pour chaque message le modèle par défaut, ou le modèle avancé quand le message demande un raisonnement complexe. En manuel, il garde le modèle choisi dans la barre de saisie.",
    enableTitle: "Router chaque message",
    enableDescription:
      "Le routeur choisit le modèle par défaut ou avancé pour chaque message. Désactivé, le chat garde le modèle choisi dans la barre de saisie.",
    notReady: "Choisissez {{parts}} avant d'activer Auto.",
    notSet: "Non défini",
    decisionTitle: "Modèle de notation",
    decisionDescription:
      "Un petit modèle de chat partagé et rapide qui note les conditions. Il ne répond jamais lui-même dans le chat.",
    defaultTitle: "Modèle par défaut",
    defaultDescription:
      "Utilisé quand aucune règle ne correspond, ou quand la cible d'une règle ne peut pas prendre ce message.",
    advancedModelTitle: "Modèle avancé",
    advancedModelDescription:
      "Router les messages qui demandent un raisonnement complexe vers un modèle plus fort. Désactivé, chaque message utilise le modèle par défaut.",
    advancedModelTarget: "Modèle avancé",
    advancedModelToggleLabel: "Router les requêtes avancées vers un modèle avancé",
    temperatureTitle: "Température",
    temperatureDescription:
      "Température d'échantillonnage pour noter les requêtes avancées. 0 garde des scores reproductibles.",
    thresholdTitle: "Seuil par défaut",
    thresholdDescription:
      "Seuil de probabilité de secours quand une condition n'a pas le sien (0–1).",
    engineTitle: "Moteur de notation",
    engineDescription: "Comment le modèle de notation est interrogé pour les scores.",
    engine: {
      structured_outputs: "Sorties structurées",
      decisions_api: "Réponse JSON",
    },
    timeoutTitle: "Délai de notation",
    timeoutDescription:
      "Millisecondes maximales pour un appel de notation avant le repli.",
    truncationTitle: "Troncature du prompt",
    truncationDescription:
      "Messages les plus récents gardés, et caractères gardés par message (tronqués au milieu).",
    maxMessages: "Messages max",
    maxChars: "Caractères max",
    promptTitle: "Modèle de prompt",
    promptDescription:
      "Instructions pour le modèle de notation. {{history}} devient la branche de conversation tronquée ; les conditions sont ajoutées automatiquement.",
    patternsTitle: "Règles de motif",
    patternsDescription:
      "Regex insensible à la casse, vérifiées avant les conditions. Le dernier motif correspondant gagne ; aucun appel de notation.",
    addPattern: "Ajouter un motif",
    noPatterns: "Aucune règle de motif.",
    patternId: "ID de règle",
    patternRegex: "Motif",
    patternRegexPlaceholder: "ex. (quick|regex)",
    patternScope: "Portée",
    scope: { latest: "Dernier message utilisateur", branch: "Branche de conversation" },
    targetModel: "Modèle cible",
    removePattern: "Retirer la règle de motif",
    patternRequired: "Une règle de motif demande un ID et une regex valide.",
    conditionsTitle: "Règles de condition",
    conditionsDescription:
      "Conditions en langage clair, notées en un appel à température 0. La première condition au-dessus ou égale à son seuil gagne.",
    addCondition: "Ajouter une condition",
    noConditions: "Aucune condition ; sans règle correspondante, le défaut s'applique.",
    conditionId: "ID de condition",
    conditionText: "Condition",
    conditionTextPlaceholder: "Quand cette condition s'applique-t-elle ?",
    conditionThreshold: "Seuil",
    useDefaultModel: "Utiliser le modèle par défaut",
    removeCondition: "Retirer la règle de condition",
    conditionRequired: "Une condition demande un ID et un texte.",
    testDescription:
      "Envoyer un message au même résolveur et au même appel de notation qu'un tour de chat, sans rien enregistrer.",
    testPlaceholder: "Message à tester",
    testAction: "Tester la route",
    testResult: "{{rule}} · {{model}} · score {{score}} · {{latency}} ms",
    testReason: "Raison : {{reason}}",
    saveFailed: "Impossible d'enregistrer les réglages de routage",
  },
  item: {
    taskBadge: "Tâche",
    imageBadge: "Image",
    moveUpTitle: "Déplacer vers le haut",
    moveUpLabel: "Déplacer {{label}} vers le haut",
    moveDownTitle: "Déplacer vers le bas",
    moveDownLabel: "Déplacer {{label}} vers le bas",
    on: "Activé",
    off: "Désactivé",
    disableLabel: "Désactiver {{label}}",
    enableLabel: "Activer {{label}}",
    editLabel: "Modifier {{label}}",
    duplicateLabel: "Dupliquer {{label}}",
    deleteLabel: "Supprimer {{label}}",
  },
  deleteDialog: {
    title: "Supprimer le modèle ?",
    description:
      "<name>{{name}}</name> sera retiré des chats. Les chats existants conservent leurs messages.",
    descriptionTaskModel:
      "<name>{{name}}</name> sera retiré des chats. Les chats existants conservent leurs messages. Les tâches en arrière-plan réutiliseront le modèle de chat actif.",
  },
  toast: {
    reorderFailed: "Impossible d’enregistrer l’ordre des modèles",
    updateFailedFallback: "Impossible de mettre à jour le modèle",
    enableFailed: "Impossible d’activer le modèle",
    disableFailed: "Impossible de désactiver le modèle",
    deleted: "Modèle supprimé",
    deleteFailed: "Impossible de supprimer le modèle",
    taskModelUpdateFailed: "Impossible de mettre à jour le modèle de tâches",
    taskModelUnchanged: "Le modèle de tâches n’a pas été modifié.",
    saved: "Modèle enregistré",
    created: "Modèle créé",
    createdSeveral_one: "{{count}} modèle ajouté",
    createdSeveral_many: "{{count}} modèles ajoutés",
    createdSeveral_other: "{{count}} modèles ajoutés",
    severalNeedServerUpdate:
      "Mettez à jour le serveur pour ajouter plusieurs modèles à la fois.",
    saveFailed: "Impossible d’enregistrer le modèle",
  },
  health: {
    check: "Vérifier",
    checkTitle: "Cliquez pour vérifier la connexion",
    checking: "Vérification…",
    checkingTitle: "Vérification de la connexion…",
    workingTitle: "Opérationnel — réponse en {{elapsedMs}} ms",
    down: "Indisponible",
  },
  connectionTester: {
    connectError: "Impossible de se connecter au fournisseur du modèle.",
    testing: "Test en cours…",
    testConnection: "Tester la connexion",
    connected: "Connecté",
    elapsedMs: "{{elapsedMs}} ms",
    elapsedMsWithTokens:
      "{{elapsedMs}} ms · {{inputTokens}} en entrée / {{outputTokens}} en sortie",
  },
  editor: {
    editTitle: "Modifier le modèle",
    description:
      "Configurez un modèle que tout le monde sur ce serveur peut utiliser.",
    backLabel: "Retour aux modèles",
    modelTypeSection: "Type de modèle",
    typeTitle: "Type",
    typeDescription:
      "Les modèles de chat gèrent les échanges. Les modèles d’image génèrent et modifient des images via les outils de chat.",
    typeChat: "Chat",
    typeImage: "Image",
    connectionTitle: "Connexion",
    connectionDescription:
      "Fournisseur, identifiants, découverte des modèles et connectivité.",
    headersLabel: "En-têtes de requête",
    headersDescription:
      "En-têtes HTTP supplémentaires pour les passerelles qui en ont besoin. <code>{{placeholder}}</code> dans une valeur est remplacé par l’ID du chat.",
    headersKeyPlaceholder: "En-tête",
    headersValuePlaceholder: "Valeur",
    headersAddLabel: "Ajouter un en-tête",
    removeHeaderRow: "Supprimer la ligne d’en-têtes de requête",
    toolCallingTitle: "Appel d’outils",
    toolCallingSupported:
      "Ce modèle ou service signale la prise en charge des outils. Testez la connexion pour vérifier le modèle et l’analyseur configurés.",
    toolCallingUnsupported:
      "Ce modèle ou service ne signale pas la prise en charge des outils. Ne l’activez que si la configuration du service l’ajoute.",
    toolCallingUnknown:
      "Autorisez des outils comme la recherche web. Les serveurs personnalisés signalent rarement cela de façon fiable ; utilisez donc Tester la connexion pour vérifier le modèle et l’analyseur du service.",
    toolCallingDisableLabel: "Désactiver l’appel d’outils",
    toolCallingEnableLabel: "Activer l’appel d’outils",
    testConnectionWithTools:
      "Envoyez une courte requête et vérifiez l’appel d’outils avec les paramètres de connexion actuels.",
    testConnectionTextOnly:
      "Envoyez une courte requête textuelle avec les paramètres de connexion actuels.",
    imageAvailabilityTitle: "Disponibilité de l’image",
    imageAvailabilityDescription:
      "Un seul modèle d’image peut être activé à la fois. Activer ce modèle désactive le modèle d’image précédent.",
    chatAvailabilityTitle: "Disponibilité en chat",
    chatAvailabilityDescription:
      "Comment ce modèle apparaît aux utilisateurs des chats.",
    displayNameTitle: "Nom affiché",
    displayNameImageDescription: "Affiché dans les paramètres des modèles.",
    displayNameChatDescription: "Affiché dans le sélecteur de modèle du chat.",
    displayNamePlaceholder: "Affiché dans le sélecteur",
    credentialsTitle: "Identifiants",
    credentialsUserDescription:
      "Chaque utilisateur peut avoir sa propre clé et sa propre URL d’API, définies dans Utilisateurs. Ceux qui n’en ont pas utilisent la connexion ci-dessus.",
    credentialsSharedDescription:
      "Tout le monde discute avec la connexion ci-dessus.",
    credentialsShared: "Partagés",
    credentialsUser: "Propres à chaque utilisateur",
    enabledTitle: "Activé",
    enabledImageDescription:
      "Rend la génération et la modification d’images disponibles dans les chats où l’appel d’outils est activé.",
    availableInChatTitle: "Disponible en chat",
    availableInChatDescription:
      "Désactivez cette option pour conserver ce modèle sans l’afficher dans les chats.",
    disableModelLabel: "Désactiver le modèle",
    enableModelLabel: "Activer le modèle",
    usageCostTitle: "Coût d’utilisation",
    usageCostOpenRouter:
      "L’utilisation du chat enregistre chaque image au tarif indiqué par OpenRouter.",
    usageCostCustom:
      "Estime le coût des images à partir de l’utilisation de tokens signalée par le backend pour chaque image. Les images restent sans tarif lorsqu’il n’en signale aucune.",
    usageCostDefault:
      "Estime le coût des images dans l’utilisation du chat. Les fournisseurs facturent les images comme des tokens de sortie ; la taille et la qualité sont donc déjà prises en compte dans chaque décompte.",
    usageCostOpenRouterNotice:
      "Aucun tarif n’est nécessaire pour les modèles d’image OpenRouter.",
    perUserSaveFirst:
      "Enregistrez ce modèle, puis définissez la clé ou l’URL d’API de chaque utilisateur dans Utilisateurs.",
    addModels_one: "Ajouter {{count}} modèle",
    addModels_many: "Ajouter {{count}} modèles",
    addModels_other: "Ajouter {{count}} modèles",
    errors: {
      invalidProviderOptions:
        "Les options du fournisseur doivent être un objet JSON valide : {{error}}",
      invalidJson: "JSON non valide",
      invalidImagePricing:
        "Saisissez des tarifs d’entrée et de sortie sous forme de nombres positifs ou nuls.",
      invalidChatPricing:
        "Saisissez les quatre tarifs sous forme de nombres positifs ou nuls.",
      updateAppForProvider:
        "Mettez à jour l’application pour modifier les modèles qui utilisent {{provider}}.",
      invalidInput: "Saisie non valide",
      invalidModel: "{{model}} : {{error}}",
      tooManyHeaders:
        "Un modèle peut envoyer au maximum {{max}} en-têtes de requête",
      emptyHeaderName: "Le nom d’un en-tête de requête ne peut pas être vide",
      invalidHeaderName:
        "« {{name}} » n’est pas un nom d’en-tête de requête valide",
      reservedHeaderName:
        "L’en-tête de requête {{name}} est défini par l’application et ne peut pas être modifié",
      duplicateHeaderName:
        "L’en-tête de requête {{name}} est indiqué deux fois",
      missingHeaderValue: "L’en-tête de requête {{name}} nécessite une valeur",
      headerValueTooLong:
        "La valeur de l’en-tête de requête {{name}} est trop longue",
      invalidHeaderValue:
        "La valeur de l’en-tête de requête {{name}} contient des caractères que les en-têtes HTTP ne peuvent pas transporter",
    },
    testConnectionTitle: "Tester la connexion",
  },
  connection: {
    providerTitle: "Fournisseur",
    providerDescription:
      "Détermine la découverte des modèles, l’authentification et le comportement d’exécution.",
    customOpenAiCompatible: "Personnalisé (compatible OpenAI)",
    apiFormatTitle: "Format de l’API",
    apiFormatAutoDescription: "Choisissez le protocole utilisé par ce serveur.",
    apiFormatAutomatic: "Automatique",
    apiFormatDescriptions: {
      "openai-images":
        "Pour les API compatibles avec OpenAI à l’adresse /images/generations.",
      "openai-chat":
        "Pour les API compatibles avec OpenAI à l’adresse /chat/completions.",
      "openai-responses":
        "Pour les API compatibles avec Open Responses à l’adresse /responses.",
      "anthropic-messages":
        "Pour les API compatibles avec Anthropic à l’adresse /messages.",
    },
    endpointTitle: "URL de base de l’API",
    endpointLocalDescription:
      "URL de base de l’API du modèle. Si OvertChat s’exécute dans Docker, utilisez host.docker.internal au lieu de localhost.",
    endpointDescription: "URL de base de l’API du modèle.",
    apiKeyTitle: "Clé API",
    apiKeyOptionalDescription:
      "Utilisée par tous les utilisateurs qui n’ont pas leur propre clé dans Utilisateurs. Laissez vide si chacun doit fournir la sienne.",
    apiKeyRequiredFor: "Obligatoire pour {{provider}}.",
    apiKeyOptionalLocalDescription:
      "Facultative pour les serveurs locaux ou personnalisés.",
    apiKeyUnknownProvider:
      "Saisissez la clé dont {{provider}} a besoin, le cas échéant.",
    requiredPlaceholder: "Obligatoire",
    optionalPlaceholder: "Facultative",
    previouslyUsedGroupLabel: "Clés API utilisées précédemment",
    previouslyUsed: "Utilisée précédemment :",
    modelTitle: "Modèle",
    modelImageDescription:
      "Choisissez un modèle d’image ou saisissez son ID manuellement.",
    modelChatDescription: "Choisissez un modèle récupéré ou saisissez un ID.",
    modelsChatDescription:
      "Choisissez un ou plusieurs modèles récupérés, ou saisissez des ID séparés par des virgules.",
    chooseModels: "Choisir des modèles",
    modelsSelected_one: "{{count}} modèle sélectionné",
    modelsSelected_many: "{{count}} modèles sélectionnés",
    modelsSelected_other: "{{count}} modèles sélectionnés",
    alreadyAdded: "Ajouté",
    selectedModelsLabel: "Modèles à ajouter",
    removeModel: "Retirer {{model}}",
    fetchedModelsLabel: "Modèles récupérés",
    noMatchingModels: "Aucun modèle correspondant.",
    refresh: "Actualiser",
    fetch: "Récupérer",
    fetchingModels: "Récupération des modèles disponibles",
    modelsFetched_one: "{{count}} modèle récupéré",
    modelsFetched_many: "{{count}} modèles récupérés",
    modelsFetched_other: "{{count}} modèles récupérés",
    addApiKeyToFetch: "Ajoutez une clé API pour récupérer les modèles.",
    autoFetchHint:
      "Les modèles se chargeront automatiquement lorsqu’ils seront prêts.",
    manualFetchHint: "Actualisez pour charger les modèles disponibles.",
    enterManually: "Saisir manuellement",
    chooseFetchedModel: "Choisir un modèle récupéré",
    chooseFetchedModels: "Choisir des modèles récupérés",
    manualModelNotice:
      "L’ID du modèle actuel n’a pas été renvoyé par le serveur ; il est donc conservé comme saisie manuelle.",
    manualModelsNotice:
      "Le serveur n’a pas renvoyé ces ID ; ils sont donc conservés tels quels : {{models}}",
    repeatedModelsNotice:
      "Déjà ajoutés : {{models}}. Les ajouter à nouveau crée une seconde copie.",
    severalModelsNotice_one:
      "Ajout de {{count}} modèle avec son nom, son appel d’outils, sa réflexion, sa fenêtre de contexte et ses tarifs par défaut. Modifiez ensuite un modèle pour changer ces valeurs.",
    severalModelsNotice_many:
      "Ajout de {{count}} modèles avec leurs noms, leur appel d’outils, leur réflexion, leur fenêtre de contexte et leurs tarifs par défaut. Modifiez ensuite un modèle pour changer ces valeurs.",
    severalModelsNotice_other:
      "Ajout de {{count}} modèles avec leurs noms, leur appel d’outils, leur réflexion, leur fenêtre de contexte et leurs tarifs par défaut. Modifiez ensuite un modèle pour changer ces valeurs.",
    searchModelsPlaceholder: "Rechercher des modèles",
    searchModelsLabel: "Rechercher des modèles",
  },
  customImage: {
    title: "Paramètres de l’API d’image",
    description:
      "Connectez une API Images compatible OpenAI et configurez la génération et l’édition.",
    generationSizeTitle: "Taille de génération",
    generationSizeDescription:
      "Utilisez une taille prise en charge par votre backend, par exemple 512x512. Laissez vide pour utiliser sa valeur par défaut. Les suggestions de chat ne peuvent pas remplacer cette taille.",
    generationSizePlaceholder: "Valeur par défaut du backend",
    responseFormatTitle: "Format de réponse",
    responseFormatDescription:
      "Les réponses URL doivent contenir une URL de données d’image intégrée.",
    responseFormatBase64: "Base64 (b64_json)",
    responseFormatUrl: "URL de données (url)",
    supportsEditingTitle: "Prise en charge de la modification d’image",
    supportsEditingDescription:
      "Activez pour modifier les images importées ou générées. Nécessite un backend et un modèle compatibles avec /images/edits.",
    editingSizeTitle: "Taille de modification",
    editingSizeDescription:
      "Remplacez la taille de génération pour les modifications, par exemple 512x512. Laissez vide pour utiliser la taille de génération, ou saisissez auto pour utiliser la valeur par défaut du backend.",
    editingSizePlaceholder: "Identique à la génération",
    extraParamsTitle: "Paramètres de requête supplémentaires",
    extraParamsDescription:
      'Objet JSON facultatif, par exemple {"seed": 7}. Utilisez-le pour les réglages de qualité ou d’échantillonnage propres au backend. Le modèle, le prompt, la taille, le format de réponse et le nombre d’images sont gérés séparément.',
    invalidJsonObject: "Saisissez un objet JSON.",
    invalidValidJsonObject: "Saisissez un objet JSON valide.",
    reservedExtraParam:
      "{{key}} ne peut pas être défini dans les paramètres d’image supplémentaires.",
    extraParamsTooLarge:
      "Les paramètres d’image supplémentaires doivent faire au maximum 16 Kio.",
  },
  advanced: {
    title: "Avancé",
    description:
      "Comportement facultatif du prompt et du fournisseur pour ce modèle.",
    hide: "Masquer",
    show: "Afficher",
    contextWindowTitle: "Fenêtre de contexte",
    contextWindowDescription:
      "Nombre maximal de tokens que ce modèle peut contenir. Les chats plus anciens sont résumés automatiquement pour laisser de la place aux réponses. Laissez vide pour utiliser la valeur détectée ou celle du catalogue.",
    contextWindowPlaceholder: "Détection automatique",
    systemPromptTitle: "Prompt système",
    systemPromptDescription:
      "Instructions facultatives envoyées avant chaque chat.",
    systemPromptPlaceholder: "Vous êtes un assistant utile…",
    providerOptionsTitle: "Options du fournisseur",
    providerOptionsDescription:
      "Options facultatives du SDK AI pour le fournisseur sélectionné.",
    providerOptionsAriaLabel: "JSON des options du fournisseur",
    providerOptionsHint:
      "Doit être un objet JSON utilisant les clés d’options du SDK AI du fournisseur sélectionné.",
    providerOptionsMustBeObject: "Doit être un objet JSON",
    pricing: {
      title: "Tarifs",
      description:
        "En dollars américains par million de tokens. Les tarifs du catalogue s’appliquent automatiquement, sauf si des tarifs personnalisés sont activés.",
      customRates: "Tarifs personnalisés",
      noCatalogPricing: "Aucun tarif au catalogue",
      customPricingLabel: "Tarifs personnalisés",
      input: "Entrée",
      output: "Sortie",
      cacheRead: "Lecture du cache",
      cacheWrite: "Écriture du cache",
      tieredCustomHint:
        "Les tarifs personnalisés fixes remplacent les paliers de contexte du catalogue.",
      tieredCatalogHint:
        "Les paliers de contexte s’appliquent automatiquement.",
      customHint: "Ces tarifs s’appliquent aux futures générations.",
      noCatalogHint:
        "Activez les tarifs personnalisés pour saisir des tarifs pour ce modèle.",
      useCatalogPricing: "Utiliser les tarifs du catalogue",
      removeCustomPricing: "Supprimer les tarifs personnalisés",
    },
  },
  thinking: {
    title: "Réflexion",
    description:
      "Niveaux de réflexion proposés dans les chats et champs de requête envoyés par chaque niveau.",
    levelsTitle: "Niveaux",
    levelsCustomDescription:
      "Les niveaux personnalisés remplacent les valeurs du catalogue et détectées.",
    levelsKnownDescription:
      "Niveaux connus : {{levels}} ({{defaultLevel}} par défaut).",
    levelsUnknownDescription:
      "Aucun niveau de réflexion n’est connu pour ce modèle. Choisissez Personnalisé pour les configurer.",
    modeAutomatic: "Automatique",
    modeCustom: "Personnalisé",
    presetsTitle: "Préréglages",
    presetsDescription:
      "Remplacent les champs de requête par une convention courante.",
    presetNone: "Aucun",
    presetDescriptions: {
      enable_thinking:
        "Activé/Désactivé via chat_template_kwargs.enable_thinking",
      thinking: "Activé/Désactivé via chat_template_kwargs.thinking",
      reasoning_effort: "Faible, moyenne et élevée via reasoning_effort",
      None: "Masquer le sélecteur de réflexion",
    },
    requestFieldsTitle: "Champs de requête",
    requestFieldsDescription:
      "Une entrée par niveau : on, off, minimal, low, medium, high, xhigh ou max. Chaque entrée est fusionnée dans le corps de la requête ; null supprime un champ. Un objet vide masque le sélecteur de réflexion.",
    requestFieldsAriaLabel: "JSON des champs de requête de réflexion",
    requestFieldsMustBeObject:
      "Doit être un objet JSON dont les valeurs sont des objets.",
    defaultLevelTitle: "Niveau par défaut",
    defaultLevelDescription:
      "Ce que fait le serveur lorsqu’aucun champ de réflexion n’est envoyé. L’interface de chat l’indique comme valeur par défaut.",
    chooseLevel: "Choisir un niveau",
    checkTitle: "Vérifier",
    checkDescription:
      "Affiche un aperçu du modèle de prompt correspondant à chaque niveau, sans générer de réponse. Les champs gérés par le serveur en dehors de ce modèle ne sont pas pris en compte.",
    checkWithServer: "Vérifier avec le serveur",
    useAsDefault: "Utiliser {{level}} par défaut",
    checkUnavailable:
      "Ce serveur ne permet pas de prévisualiser le prompt ; les champs ne peuvent donc pas être vérifiés sans générer de réponse.",
    checkRejected: "Le serveur a refusé les champs pour {{levels}}.",
    checkIdentical: "{{levels}} produisent le même prompt.",
    checkDistinct: "Chaque niveau produit un prompt distinct.",
    checkMatchesDefault:
      "Sans champs de réflexion, le serveur produit le même résultat que {{level}}.",
    levels: {
      on: "Activée",
      off: "Désactivée",
      minimal: "Minimale",
      low: "Faible",
      medium: "Moyenne",
      high: "Élevée",
      xhigh: "Très élevée",
      max: "Maximale",
    },
    unknownLevel:
      "Niveau de réflexion inconnu « {{level}} ». Utilisez {{levels}}.",
    missingOnOffOrEffort:
      "Configurez à la fois on et off, ou au moins un niveau d’effort.",
    missingDefaultLevel:
      "Choisissez le niveau de réflexion par défaut du serveur.",
    defaultLevelNotConfigured:
      "Le niveau de réflexion par défaut doit être l’un des niveaux configurés.",
    onOnlyDefaultWithEfforts:
      "Lorsque des niveaux d’effort sont configurés, « on » n’est proposé que comme niveau par défaut.",
    checking: "Vérification…",
  },
  userCredentials: {
    title: "Utilisateurs",
    description:
      "Chaque utilisateur peut utiliser sa propre clé et sa propre URL d’API. Laissez un champ vide pour utiliser celles du modèle.",
    loadError: "Impossible de charger les utilisateurs",
    loading: "Chargement des utilisateurs…",
    removedTitle: "Utilisation des identifiants du modèle",
    savedTitle: "Informations d’accès enregistrées",
    saveErrorTitle: "Impossible d’enregistrer l’identifiant",
    saveErrorFallback: "Échec de la requête",
    statusOwnKey: "clé personnelle {{maskedKey}}",
    statusOwnEndpoint: "URL d’API personnelle {{baseUrl}}",
    statusOwnBoth:
      "clé personnelle {{maskedKey}} · URL d’API personnelle {{baseUrl}}",
    statusDefault: "Utilise la clé et l’URL d’API du modèle",
    apiKeyLabel: "Clé API pour {{who}}",
    apiKeyPlaceholder: "Laissez vide pour utiliser la clé du modèle",
    endpointLabel: "URL d’API pour {{who}}",
    endpointPlaceholder: "Laissez vide pour utiliser {{baseUrl}}",
    saveLabel: "Enregistrer l’identifiant pour {{who}}",
    removeLabel: "Supprimer l’identifiant pour {{who}}",
    change: "Modifier",
    changeLabel: "Modifier l’identifiant pour {{who}}",
    setUp: "Configurer",
    setUpLabel: "Configurer l’identifiant pour {{who}}",
  },
  mobile: {
    validation: {
      nameAndModelRequired: "Saisissez un nom affiché et un ID de modèle.",
      invalidEndpoint: "Saisissez une URL d’API en HTTP ou HTTPS.",
      apiKeyRequired: "Saisissez la clé API du fournisseur.",
      providerOptionsObject:
        "Les options du fournisseur doivent être un objet JSON.",
      invalidContextWindow:
        "La fenêtre de contexte doit être un nombre entier positif.",
      invalidPricing:
        "Les tarifs doivent contenir des nombres positifs ou nuls.",
    },
    list: {
      availableTitle: "Modèles disponibles",
      doneReorderingLabel: "Terminer la réorganisation des modèles",
      reorderLabel: "Réorganiser les modèles",
      reorder: "Réorganiser",
      savingOrder: "Enregistrement de l’ordre…",
      reorderHint:
        "Utilisez les flèches pour définir l’ordre des modèles pour tout le monde. Les modifications sont enregistrées automatiquement.",
      sectionDescription:
        "Ouvrez un modèle pour le modifier, le tester ou changer sa disponibilité.",
      rowDetailChat: "{{provider}} · Chat",
      rowDetailImage: "{{provider}} · Image",
      statusEnabled: "Activé",
      statusDisabled: "Désactivé",
      statusEnabledTask: "Activé · Modèle de tâches",
      statusDisabledTask: "Désactivé · Modèle de tâches",
      noMatchesTitle: "Aucun modèle correspondant",
      noMatchesDetail: "Essayez un autre nom ou un autre fournisseur.",
      emptyDetail: "Ajoutez votre premier modèle de chat ou d’image.",
      backgroundTasksDescription:
        "Le modèle de tâches génère les titres des chats pour tout le monde sur ce serveur.",
      searchTaskModel: "Rechercher le modèle de tâches",
      emptyTitle: "Aucun modèle configuré",
    },
    editor: {
      notFound: "Ce modèle n’existe plus.",
      availabilityTitle: "Disponibilité",
      imageAvailabilityDescription:
        "Activer ce modèle d’image désactive l’autre modèle d’image.",
      connectionDescription:
        "Les modèles configurés sont partagés par tout le monde sur ce serveur.",
      endpointHint: "Adresse joignable depuis votre serveur OvertChat.",
      discoverModels: "Découvrir les modèles",
      noModelsDiscovered:
        "Aucun modèle trouvé. Saisissez un ID de modèle manuellement.",
      discoveredModels: "Modèles découverts",
      searchProvider: "Rechercher un fournisseur",
      searchDiscoveredModels: "Rechercher parmi les modèles découverts",
      modelIdLabel: "ID du modèle",
      hideAdvanced: "Masquer les paramètres avancés",
      showAdvanced: "Afficher les paramètres avancés",
      contextWindowHint: "Laissez vide pour la détection automatique.",
      contextWindowHintDetected:
        "Laissez vide pour la détection automatique ({{tokens}} tokens).",
      providerOptionsLabel: "Options du fournisseur (JSON)",
      pricing: {
        input: "Tarif d’entrée",
        output: "Tarif de sortie",
        cacheRead: "Tarif de lecture du cache",
        cacheWrite: "Tarif d’écriture du cache",
        unitHint: "USD par million de tokens",
      },
      imageOptionsTitle: "Options d’image",
      imageOptionsDescription:
        "Taille, format de réponse, prise en charge de l’édition et champs de requête supplémentaires.",
      connectedInMs: "Connecté en {{elapsedMs}} ms.",
      save: "Enregistrer le modèle",
      manageTitle: "Gérer le modèle",
      deleteAction: "Supprimer le modèle",
      deleteMessage:
        "{{label}} ne sera plus disponible pour les nouvelles requêtes. Les chats existants sont conservés.",
    },
  },
  preferences: {
    loadDefaultFailed: "Impossible de charger le modèle par défaut",
    saveDefaultFailed: "Impossible d’enregistrer le modèle par défaut",
  },
  providers: {
    custom: "Personnalisé",
  },
};
