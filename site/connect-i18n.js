/* The words of the /connect page that its script writes, in every language the site speaks; the words the HTML holds
   are in each language's page (connect/index.html, en/connect/index.html), as everywhere on the site. Keys are the
   same in every language: the unit test refuses one that is missing.

   In a step, {mcp} is the MCP address (shown as code, with its copy button) and {setup} the assistant's own settings
   page (a link). */
(function (root) {
  'use strict';

  const fr = {
    status: {
      available: 'Disponible',
      manual_setup: 'Installation manuelle',
      coming_soon: 'Bientôt',
      unavailable: 'Indisponible',
    },
    copy: 'Copier',
    copied: 'Copié',
    copyFailed: 'Copie impossible : sélectionnez le texte et copiez-le à la main.',
    copyLabel: 'Copier l’adresse du serveur MCP',
    copyPromptLabel: 'Copier la demande : ',
    copiedAnnounce: 'Copié dans le presse-papiers.',
    newTab: '(s’ouvre dans un nouvel onglet)',
    showSteps: 'Voir les étapes',
    hideSteps: 'Masquer les étapes',
    manualSetup: 'Installation manuelle',
    docs: 'Documentation de {vendor}',
    docsGeneric: 'Le protocole MCP',
    mcpUrl: 'Adresse du serveur MCP',
    transport: 'Transport',
    transportValue: 'Streamable HTTP (POST)',
    auth: 'Connexion',
    authValue:
      'OAuth 2.1, seulement quand un outil a besoin de votre compte. La recherche, les disponibilités et les prix répondent sans compte.',
    discovery: 'Découverte OAuth',
    signIn: 'Avec votre compte',
    unavailable:
      'L’adresse du serveur MCP n’est pas configurée sur cette page : cette intégration ne peut pas être proposée pour l’instant.',
    signInNote:
      'Une connexion à Port Ouvert n’est demandée que pour vos réservations, vos annonces ou un paiement, et un assistant ne réserve jamais sans votre approbation sur Port Ouvert.',
    integrations: {
      chatgpt: {
        description: 'Découvrez et réservez des logements directement dans vos conversations ChatGPT.',
        action: 'Ouvrir dans ChatGPT',
        pendingNote:
          'L’application Port Ouvert n’est pas encore publiée dans l’annuaire de ChatGPT. Vous pouvez déjà l’ajouter comme serveur MCP personnalisé :',
        steps: [
          'Ouvrez ChatGPT sur le web, à la page Plugins : {setup}.',
          'Sélectionnez le bouton +, puis « Add custom MCP server ».',
          'Nommez-le Port Ouvert et collez l’adresse du serveur dans « Server URL » : {mcp}',
          'Comme authentification, choisissez « OAuth or no authentication ».',
          'Lisez l’avertissement, confirmez avec « I understand and want to continue », puis « Create as a plugin ».',
          'Installez le plugin, puis tapez @Port Ouvert dans une conversation. ChatGPT vous demandera de vous connecter quand un outil en aura besoin.',
        ],
        requirements:
          'ChatGPT sur le web. Dans un espace de travail, l’administrateur peut restreindre l’ajout de serveurs MCP.',
      },
      claude: {
        description: 'Connectez Port Ouvert à Claude et découvrez une réservation en conversation.',
        action: 'Connecter à Claude',
        actionNote:
          'Le lien ouvre la fenêtre « Add custom connector » de Claude, déjà remplie : vous la vérifiez et la confirmez.',
        steps: [
          'Ouvrez Claude, puis Customize › Connectors : {setup}.',
          'Cliquez sur « + Add », puis « Add custom connector ».',
          'Collez l’adresse du serveur Port Ouvert, puis « Continue » : {mcp}',
          'Gardez la connexion OAuth détectée, puis cliquez sur « Add ».',
          'Cliquez sur « Connect » et connectez-vous à Port Ouvert si on vous le demande.',
        ],
        requirements:
          'Plans Free (un seul connecteur personnalisé), Pro, Max, Team et Enterprise. Sur Team et Enterprise, un propriétaire de l’organisation l’ajoute dans Organization settings › Connectors, puis chacun clique sur « Connect ».',
      },
      gemini: {
        description: 'Port Ouvert n’est pas encore disponible dans Gemini.',
        comingSoon: 'Bientôt',
        comingSoonNote: 'Aucune intégration n’est publiée pour Gemini : nous l’annoncerons ici quand elle existera.',
      },
      mcp: {
        name: 'Autres assistants MCP',
        description:
          'Tout client compatible avec le Model Context Protocol et les serveurs distants peut se connecter à Port Ouvert avec cette adresse.',
        steps: [
          'Dans votre client, ajoutez un serveur MCP distant (Streamable HTTP) avec cette adresse : {mcp}',
          'Laissez le client découvrir la connexion OAuth : le serveur la décrit lui-même.',
          'Connectez-vous à Port Ouvert quand le client vous le demande, et seulement pour les outils qui en ont besoin.',
        ],
      },
    },
    audiences: { traveller: 'Pour les voyageurs', host: 'Pour les hôtes' },
    prompts: {
      'seaside-la-rochelle': 'Trouve-moi un appartement en bord de mer à La Rochelle pour deux personnes ce week-end.',
      'barcelona-under-100': 'Trouve un logement à Barcelone à moins de 100 € la nuit.',
      chatelaillon: 'Montre-moi les logements disponibles à Châtelaillon-Plage.',
      family: 'Trouve un logement pour deux adultes et deux enfants pour nos prochaines vacances.',
      'my-bookings': 'Montre-moi mes prochaines réservations Port Ouvert.',
      'host-upcoming': 'Montre-moi mes prochaines réservations.',
      'host-requests': 'Liste mes demandes de réservation en attente.',
      'host-availability': 'Vérifie les disponibilités de mon logement.',
    },
  };

  const en = {
    status: {
      available: 'Available',
      manual_setup: 'Manual setup',
      coming_soon: 'Coming soon',
      unavailable: 'Unavailable',
    },
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Could not copy: select the text and copy it yourself.',
    copyLabel: 'Copy the MCP server URL',
    copyPromptLabel: 'Copy the prompt: ',
    copiedAnnounce: 'Copied to the clipboard.',
    newTab: '(opens in a new tab)',
    showSteps: 'Show the steps',
    hideSteps: 'Hide the steps',
    manualSetup: 'Manual setup',
    docs: '{vendor} documentation',
    docsGeneric: 'The MCP protocol',
    mcpUrl: 'MCP server URL',
    transport: 'Transport',
    transportValue: 'Streamable HTTP (POST)',
    auth: 'Sign-in',
    authValue:
      'OAuth 2.1, only when a tool needs your account. Search, availability and prices answer without an account.',
    discovery: 'OAuth discovery',
    signIn: 'With your account',
    unavailable: 'The MCP server URL is not configured on this page, so this integration cannot be offered right now.',
    signInNote:
      'Port Ouvert asks you to sign in only for your bookings, your listings or a payment, and an assistant never books without your approval on Port Ouvert.',
    integrations: {
      chatgpt: {
        description: 'Discover and book accommodations directly in your ChatGPT conversations.',
        action: 'Open in ChatGPT',
        pendingNote:
          'The Port Ouvert app is not published in ChatGPT’s directory yet. You can already add it as a custom MCP server:',
        steps: [
          'Open ChatGPT on the web, on the Plugins page: {setup}.',
          'Select the + button, then “Add custom MCP server”.',
          'Name it Port Ouvert and paste the server URL in “Server URL”: {mcp}',
          'For authentication, choose “OAuth or no authentication”.',
          'Read the warning, confirm with “I understand and want to continue”, then “Create as a plugin”.',
          'Install the plugin, then type @Port Ouvert in a conversation. ChatGPT asks you to sign in when a tool needs it.',
        ],
        requirements: 'ChatGPT on the web. In a workspace, an administrator may restrict adding MCP servers.',
      },
      claude: {
        description: 'Connect Port Ouvert to Claude and discover a conversational booking experience.',
        action: 'Connect to Claude',
        actionNote: 'The link opens Claude’s “Add custom connector” dialog, prefilled: you review it and confirm.',
        steps: [
          'Open Claude, then Customize › Connectors: {setup}.',
          'Click “+ Add”, then “Add custom connector”.',
          'Paste the Port Ouvert server URL, then “Continue”: {mcp}',
          'Keep the detected OAuth sign-in, then click “Add”.',
          'Click “Connect” and sign in to Port Ouvert if asked.',
        ],
        requirements:
          'Free (one custom connector), Pro, Max, Team and Enterprise plans. On Team and Enterprise, an organization Owner adds it in Organization settings › Connectors, then each member clicks “Connect”.',
      },
      gemini: {
        description: 'Port Ouvert is not available in Gemini yet.',
        comingSoon: 'Coming soon',
        comingSoonNote: 'No integration is published for Gemini: we will announce it here once it exists.',
      },
      mcp: {
        name: 'Other MCP assistants',
        description:
          'Any client that supports the Model Context Protocol and remote servers can connect to Port Ouvert with this URL.',
        steps: [
          'In your client, add a remote MCP server (Streamable HTTP) with this URL: {mcp}',
          'Let the client discover the OAuth sign-in: the server describes it itself.',
          'Sign in to Port Ouvert when the client asks, and only for the tools that need it.',
        ],
      },
    },
    audiences: { traveller: 'For travellers', host: 'For hosts' },
    prompts: {
      'seaside-la-rochelle': 'Find me a seaside apartment in La Rochelle for two people this weekend.',
      'barcelona-under-100': 'Find accommodation in Barcelona for less than €100 per night.',
      chatelaillon: 'Show me available homes in Châtelaillon-Plage.',
      family: 'Find a home for two adults and two children for our next holiday.',
      'my-bookings': 'Show me my upcoming Port Ouvert reservations.',
      'host-upcoming': 'Show me my upcoming reservations.',
      'host-requests': 'List my pending booking requests.',
      'host-availability': 'Check the availability of my property.',
    },
  };

  root.OpenStayConnectI18n = { fr, en };
})(typeof window !== 'undefined' ? window : globalThis);
