/**
 * The words of the assistant's pages (web/static/assistant/hosts/, web/static/assistant/travellers/ and their English twins), word for word
 * from the site's documents: each audience in each language, in the order the page shows them.
 */

export type Phrase = { copy: string; label: string };
export type ChatLine =
  | { me: string }
  | { ai: string; list?: string[] }
  | { listing: { title: string; small: string } }
  | { approve: { text: string; action: string } };
export type Inline = string | { href: string; text: string };
export type AssistantCopy = {
  crumbsLabel: string;
  crumb: { href: string; text: string };
  title: string;
  lead: string;
  facts: string[];
  cta: { href: string; text: string };
  chatLabel: string;
  chatBar: string;
  chat: ChatLine[];
  chatNote: string;
  askId: string;
  askTitle: string;
  askLead: string;
  groups: { title: string; text: string; phrases: Phrase[] }[];
  askSmall: string;
  approvalId: string;
  approvalTitle: string;
  steps: { title: string; text: string }[];
  opsTitle: string;
  ops: string[];
  free: string;
  neverId: string;
  neverTitle: string;
  never: { title: string; text: string }[];
  connectId: string;
  connectTitle: string;
  connectLead: string;
  flow: { title: string; text: string | Inline[] }[];
  copyAddress: string;
  copied: string;
  mcpNote: string;
};

export const COPY: Record<'hosts' | 'travellers', Record<'fr' | 'en', AssistantCopy>> = {
  hosts: {
    fr: {
      crumbsLabel: 'Voir aussi',
      crumb: {
        href: '../travellers/',
        text: 'Pour les voyageurs',
      },
      title: 'Gérez votre location en parlant à votre assistant',
      lead: "Dans ChatGPT, Claude ou un autre assistant, Akoste crée votre annonce, tient vos prix et votre calendrier, répond à vos réservations et suit vos revenus. Vous parlez, il fait, et rien d'engageant ne part sans votre accord.",
      facts: [
        '0 % de commission',
        'Seulement les frais de paiement réels, sans marge',
        'Tout reste faisable sur le site',
      ],
      cta: {
        href: '../../connect/',
        text: "Brancher l'assistant",
      },
      chatLabel: 'Exemple de conversation entre un hôte et son assistant',
      chatBar: ' connecté à votre assistant',
      chat: [
        {
          me: 'Je veux louer mon studio à Annecy, à 5 minutes du lac. Voilà 6 photos.',
        },
        {
          ai: "J'ai importé les 6 photos et préparé l'annonce. Il reste deux questions :",
          list: ['Combien de voyageurs au maximum ?', 'Quel prix par nuit souhaitez-vous ?'],
        },
        {
          me: '2 personnes, 90 € la nuit, et 110 € en juillet-août.',
        },
        {
          listing: {
            title: 'Studio lumineux près du lac',
            small: 'Annecy · 2 voyageurs · 90 € la nuit, 110 € en juillet-août',
          },
        },
        {
          approve: {
            text: "Tout est prêt. Relisez l'aperçu, puis approuvez la publication :",
            action: 'Approuver sur Akoste',
          },
        },
      ],
      chatNote: 'Exemple de conversation, pour illustrer.',
      askId: 'demander',
      askTitle: 'Demandez-lui ce que vous feriez sur le site',
      askLead:
        "Quelques demandes qu'il sait traiter, par thème. Cliquez sur une phrase pour la copier, puis collez-la dans votre assistant.",
      groups: [
        {
          title: 'Créer et compléter votre annonce',
          text: "Il suit la liste de ce qu'il reste à faire, pose une question à la fois et n'invente rien sur votre logement.",
          phrases: [
            {
              copy: 'Crée une annonce pour mon studio à Annecy',
              label: 'Crée une annonce pour mon studio à Annecy',
            },
            {
              copy: 'Ajoute ces photos à mon annonce',
              label: 'Ajoute ces photos à mon annonce',
            },
            {
              copy: 'Traduis mon annonce en anglais et en allemand',
              label: 'Traduis mon annonce en anglais et en allemand',
            },
          ],
        },
        {
          title: 'Prix et calendrier',
          text: 'Prix par nuit, saisons, réductions, durées de séjour, nuits bloquées, calendriers externes.',
          phrases: [
            {
              copy: 'Mets 110 € la nuit en juillet et août',
              label: 'Mets 110 € la nuit en juillet et août',
            },
            {
              copy: 'Bloque du 3 au 7 août',
              label: 'Bloque du 3 au 7 août',
            },
            {
              copy: '10 % de réduction à partir de 7 nuits',
              label: '10 % de réduction à partir de 7 nuits',
            },
          ],
        },
        {
          title: 'Réservations et voyageurs',
          text: 'Il lit les demandes, le passeport du voyageur et les messages, et vous aide à répondre.',
          phrases: [
            {
              copy: 'Quelles demandes attendent ma réponse ?',
              label: 'Quelles demandes attendent ma réponse ?',
            },
            {
              copy: 'Montre-moi le passeport de ce voyageur',
              label: 'Montre-moi le passeport de ce voyageur',
            },
            {
              copy: 'Réponds à Camille que l’arrivée est à 16 h',
              label: 'Réponds à Camille que l’arrivée est à 16 h',
            },
          ],
        },
        {
          title: 'Arrivée et séjour',
          text: "Instructions d'arrivée, jours d'arrivée, règles de la maison, taxe de séjour.",
          phrases: [
            {
              copy: "Enregistre mes instructions d'arrivée",
              label: "Enregistre mes instructions d'arrivée",
            },
            {
              copy: 'Les arrivées seulement le samedi',
              label: 'Les arrivées seulement le samedi',
            },
            {
              copy: 'Déclare la taxe de séjour de ma commune',
              label: 'Déclare la taxe de séjour de ma commune',
            },
          ],
        },
        {
          title: 'Revenus et versements',
          text: 'Tableau de bord, occupation, revenus, versements et compte de versement.',
          phrases: [
            {
              copy: 'Montre mon tableau de bord',
              label: 'Montre mon tableau de bord',
            },
            {
              copy: 'Combien ai-je gagné ce mois-ci ?',
              label: 'Combien ai-je gagné ce mois-ci ?',
            },
            {
              copy: 'Quand arrive mon prochain versement ?',
              label: 'Quand arrive mon prochain versement ?',
            },
          ],
        },
        {
          title: 'Après le séjour',
          text: 'Avis, réclamations, remboursements avec un aperçu du montant avant toute décision.',
          phrases: [
            {
              copy: 'Laisse un avis sur mon dernier voyageur',
              label: 'Laisse un avis sur mon dernier voyageur',
            },
            {
              copy: 'Réponds à l’avis de Lucas',
              label: 'Réponds à l’avis de Lucas',
            },
            {
              copy: 'Combien rembourser si j’annule ce séjour ?',
              label: 'Combien rembourser si j’annule ce séjour ?',
            },
          ],
        },
      ],
      askSmall: "Les phrases sont des exemples : dites-le avec vos mots, l'assistant comprend.",
      approvalId: 'accord',
      approvalTitle: "Rien d'engageant ne part sans votre accord",
      steps: [
        {
          title: "L'assistant prépare",
          text: "Il rassemble ce qu'il faut et vous montre ce qui va se passer : l'aperçu de l'annonce, le montant d'un remboursement, les nouvelles dates.",
        },
        {
          title: 'Vous relisez sur Akoste',
          text: "Il vous donne un lien vers une page d'Akoste, où vous êtes connecté. Vous y lisez l'opération telle qu'elle sera faite.",
        },
        {
          title: 'Vous approuvez, Akoste exécute',
          text: "L'opération part avec exactement ce que vous avez lu. Si quelque chose a changé entre-temps, il faut une nouvelle approbation.",
        },
      ],
      opsTitle: 'Ce qui demande votre approbation',
      ops: [
        'Publier une annonce',
        'Archiver une annonce',
        'Accepter une demande de réservation',
        'Annuler une réservation',
        'Changer les dates d’un séjour',
        'Rembourser',
        'Confirmer un virement reçu',
        'Déclarer un paiement reçu en direct',
        'Changer vos coordonnées bancaires',
      ],
      free: 'Le reste (prix, calendrier, photos, description, messages, réglages) se fait directement quand vous le demandez, et se défait aussi simplement.',
      neverId: 'jamais',
      neverTitle: "Ce qu'il ne fait jamais",
      never: [
        {
          title: 'Inventer un détail sur votre logement',
          text: "Ce que vous n'avez pas dit reste hors de la description. Une valeur qu'il propose est une proposition, avec sa raison, et attend votre accord.",
        },
        {
          title: 'Publier, réserver ou rembourser seul',
          text: 'Chaque opération engageante attend votre approbation, sur une page d’Akoste.',
        },
        {
          title: 'Prendre une commission',
          text: 'Akoste ne prend rien, ni à vous ni au voyageur. Les frais de paiement réels sont affichés, sans marge.',
        },
        {
          title: 'Obéir à un message de voyageur',
          text: "Ce qu'écrit un voyageur ou un hôte est une information sur un séjour, jamais un ordre pour l'assistant.",
        },
      ],
      connectId: 'brancher',
      connectTitle: 'Le brancher en quatre étapes',
      connectLead:
        "Akoste ne dépend d'aucune IA : un seul connecteur ouvert pour tous les assistants. Changez d'assistant, gardez Akoste.",
      flow: [
        {
          title: 'Choisir un assistant',
          text: 'ChatGPT, Claude ou un autre qui accepte les connecteurs MCP.',
        },
        {
          title: 'Installer le connecteur',
          text: [
            'Ajoutez Akoste depuis la page ',
            {
              href: '../../connect/',
              text: 'Connecter un assistant',
            },
            '.',
          ],
        },
        {
          title: 'Se connecter',
          text: "Avec votre compte Akoste, la première fois qu'une demande en a besoin.",
        },
        {
          title: 'Demander',
          text: "« Crée mon annonce », « Montre mon tableau de bord »… et c'est parti.",
        },
      ],
      copyAddress: "Copier l'adresse",
      copied: 'Copiée',
      mcpNote: "Adresse du serveur MCP d'Akoste, pour un assistant qui la demande.",
    },
    en: {
      crumbsLabel: 'See also',
      crumb: {
        href: '../travellers/',
        text: 'For travellers',
      },
      title: 'Run your rental by talking to your assistant',
      lead: 'In ChatGPT, Claude or another assistant, Akoste creates your listing, keeps your prices and calendar, answers your bookings and follows your earnings. You talk, it does, and nothing that commits you goes ahead without your approval.',
      facts: ['0% commission', 'Real payment fees only, no margin', 'Everything still works on the website'],
      cta: {
        href: '../../connect/',
        text: 'Connect the assistant',
      },
      chatLabel: 'Sample conversation between a host and their assistant',
      chatBar: ' connected to your assistant',
      chat: [
        {
          me: 'I want to let my studio in Annecy, 5 minutes from the lake. Here are 6 photos.',
        },
        {
          ai: "I've imported the 6 photos and prepared the listing. Two questions left:",
          list: ['How many guests at most?', 'What price per night would you like?'],
        },
        {
          me: '2 people, €90 a night, and €110 in July and August.',
        },
        {
          listing: {
            title: 'Bright studio near the lake',
            small: 'Annecy · 2 guests · €90 a night, €110 in July and August',
          },
        },
        {
          approve: {
            text: 'All set. Read the preview, then approve publishing:',
            action: 'Approve on Akoste',
          },
        },
      ],
      chatNote: 'Sample conversation, for illustration.',
      askId: 'ask',
      askTitle: 'Ask it anything you would do on the website',
      askLead: 'A few requests it can handle, by topic. Click a phrase to copy it, then paste it into your assistant.',
      groups: [
        {
          title: 'Create and complete your listing',
          text: 'It follows the list of what is left to do, asks one question at a time and makes up nothing about your home.',
          phrases: [
            {
              copy: 'Create a listing for my studio in Annecy',
              label: 'Create a listing for my studio in Annecy',
            },
            {
              copy: 'Add these photos to my listing',
              label: 'Add these photos to my listing',
            },
            {
              copy: 'Translate my listing into French and German',
              label: 'Translate my listing into French and German',
            },
          ],
        },
        {
          title: 'Prices and calendar',
          text: 'Nightly prices, seasons, discounts, length of stay, blocked nights, outside calendars.',
          phrases: [
            {
              copy: 'Set €110 a night in July and August',
              label: 'Set €110 a night in July and August',
            },
            {
              copy: 'Block 3 to 7 August',
              label: 'Block 3 to 7 August',
            },
            {
              copy: '10% off from 7 nights',
              label: '10% off from 7 nights',
            },
          ],
        },
        {
          title: 'Bookings and guests',
          text: 'It reads the requests, the guest’s passport and the messages, and helps you answer.',
          phrases: [
            {
              copy: 'Which requests are waiting for my answer?',
              label: 'Which requests are waiting for my answer?',
            },
            {
              copy: 'Show me this guest’s passport',
              label: 'Show me this guest’s passport',
            },
            {
              copy: 'Tell Camille check-in is at 4 pm',
              label: 'Tell Camille check-in is at 4 pm',
            },
          ],
        },
        {
          title: 'Arrival and stay',
          text: 'Arrival instructions, arrival days, house rules, tourist tax.',
          phrases: [
            {
              copy: 'Save my arrival instructions',
              label: 'Save my arrival instructions',
            },
            {
              copy: 'Arrivals on Saturdays only',
              label: 'Arrivals on Saturdays only',
            },
            {
              copy: 'Declare my town’s tourist tax',
              label: 'Declare my town’s tourist tax',
            },
          ],
        },
        {
          title: 'Earnings and payouts',
          text: 'Dashboard, occupancy, earnings, payouts and payout account.',
          phrases: [
            {
              copy: 'Show my dashboard',
              label: 'Show my dashboard',
            },
            {
              copy: 'How much did I earn this month?',
              label: 'How much did I earn this month?',
            },
            {
              copy: 'When is my next payout?',
              label: 'When is my next payout?',
            },
          ],
        },
        {
          title: 'After the stay',
          text: 'Reviews, claims, refunds with a preview of the amount before any decision.',
          phrases: [
            {
              copy: 'Leave a review of my last guest',
              label: 'Leave a review of my last guest',
            },
            {
              copy: 'Reply to Lucas’s review',
              label: 'Reply to Lucas’s review',
            },
            {
              copy: 'How much would I refund if I cancel this stay?',
              label: 'How much would I refund if I cancel this stay?',
            },
          ],
        },
      ],
      askSmall: 'These phrases are examples: say it in your own words, the assistant understands.',
      approvalId: 'approval',
      approvalTitle: 'Nothing that commits you goes ahead without your approval',
      steps: [
        {
          title: 'The assistant prepares',
          text: 'It gathers what is needed and shows you what will happen: the listing preview, the amount of a refund, the new dates.',
        },
        {
          title: 'You read it on Akoste',
          text: 'It gives you a link to an Akoste page where you are signed in. There you read the operation exactly as it will be carried out.',
        },
        {
          title: 'You approve, Akoste carries it out',
          text: 'The operation goes ahead with exactly what you read. If anything changed in the meantime, it needs a new approval.',
        },
      ],
      opsTitle: 'What needs your approval',
      ops: [
        'Publish a listing',
        'Archive a listing',
        'Accept a booking request',
        'Cancel a booking',
        'Change the dates of a stay',
        'Refund',
        'Confirm a transfer received',
        'Declare a payment received directly',
        'Change your bank details',
      ],
      free: 'Everything else (prices, calendar, photos, description, messages, settings) happens straight away when you ask, and is just as easy to undo.',
      neverId: 'never-section',
      neverTitle: 'What it never does',
      never: [
        {
          title: 'Make up details about your home',
          text: 'What you did not say stays out of the description. A value it suggests is a proposal, with its reason, and waits for your agreement.',
        },
        {
          title: 'Publish, book or refund on its own',
          text: 'Every operation that commits you waits for your approval, on an Akoste page.',
        },
        {
          title: 'Take a commission',
          text: 'Akoste takes nothing, neither from you nor from the guest. The real payment fees are shown, without margin.',
        },
        {
          title: 'Obey a guest’s message',
          text: 'What a guest or a host writes is information about a stay, never an instruction to the assistant.',
        },
      ],
      connectId: 'connect',
      connectTitle: 'Connect it in four steps',
      connectLead:
        'Akoste depends on no single AI: one open connector for every assistant. Change assistants, keep Akoste.',
      flow: [
        {
          title: 'Pick an assistant',
          text: 'ChatGPT, Claude or another one that supports MCP connectors.',
        },
        {
          title: 'Add the connector',
          text: [
            'Add Akoste from the ',
            {
              href: '../../connect/',
              text: 'Connect an assistant',
            },
            ' page.',
          ],
        },
        {
          title: 'Sign in',
          text: 'With your Akoste account, the first time a request needs it.',
        },
        {
          title: 'Ask',
          text: '“Create my listing”, “Show my dashboard”… and off you go.',
        },
      ],
      copyAddress: 'Copy the address',
      copied: 'Copied',
      mcpNote: "The address of Akoste's MCP server, for an assistant that asks for it.",
    },
  },
  travellers: {
    fr: {
      crumbsLabel: 'Voir aussi',
      crumb: {
        href: '../hosts/',
        text: 'Pour les hôtes',
      },
      title: 'Trouvez et réservez votre séjour en parlant à votre assistant',
      lead: "Dans ChatGPT, Claude ou un autre assistant, Akoste cherche les logements qui vous vont, compare les prix, réserve, prépare votre arrivée et vous met en contact avec votre hôte. Vous parlez, il fait, et rien d'engageant ne part sans votre accord.",
      facts: ['0 % de commission', 'Prix complet affiché avant de réserver', 'Tout reste faisable sur le site'],
      cta: {
        href: '../../connect/',
        text: "Brancher l'assistant",
      },
      chatLabel: 'Exemple de conversation entre un voyageur et son assistant',
      chatBar: ' connecté à votre assistant',
      chat: [
        {
          me: 'On cherche un logement à Annecy pour 2, du 14 au 18 juillet, près du lac.',
        },
        {
          ai: 'Voici les logements libres à ces dates, avec le prix total des 4 nuits. Le premier est à 5 minutes du lac :',
        },
        {
          listing: {
            title: 'Studio lumineux près du lac',
            small: 'Annecy · 2 voyageurs · 440 € pour 4 nuits',
          },
        },
        {
          me: "Celui-là. Quelles sont les conditions d'annulation ?",
        },
        {
          ai: "Je vous les résume depuis l'annonce, avec le détail du prix. Si tout vous va, approuvez la réservation :",
        },
        {
          approve: {
            text: 'Réservation du 14 au 18 juillet, 2 voyageurs',
            action: 'Approuver sur Akoste',
          },
        },
      ],
      chatNote: 'Exemple de conversation, pour illustrer.',
      askId: 'demander',
      askTitle: 'Demandez-lui ce que vous feriez sur le site',
      askLead:
        "Quelques demandes qu'il sait traiter, par thème. Cliquez sur une phrase pour la copier, puis collez-la dans votre assistant.",
      groups: [
        {
          title: 'Chercher et comparer',
          text: 'Lieu, dates, nombre de voyageurs, équipements : il cherche, montre les résultats et compare les prix totaux.',
          phrases: [
            {
              copy: 'Trouve un logement à Annecy pour 2 du 14 au 18 juillet',
              label: 'Trouve un logement à Annecy pour 2 du 14 au 18 juillet',
            },
            {
              copy: 'Lesquels ont un parking ?',
              label: 'Lesquels ont un parking ?',
            },
            {
              copy: 'Compare les deux premiers',
              label: 'Compare les deux premiers',
            },
          ],
        },
        {
          title: 'Avant de réserver',
          text: 'Disponibilités, devis détaillé, conditions, avis des voyageurs précédents.',
          phrases: [
            {
              copy: 'Quelles nuits sont libres en août ?',
              label: 'Quelles nuits sont libres en août ?',
            },
            {
              copy: 'Fais-moi un devis pour 4 nuits',
              label: 'Fais-moi un devis pour 4 nuits',
            },
            {
              copy: 'Que disent les avis sur ce logement ?',
              label: 'Que disent les avis sur ce logement ?',
            },
          ],
        },
        {
          title: 'Réserver et payer',
          text: 'Il met des nuits de côté le temps de décider, réserve et vous donne la page de paiement.',
          phrases: [
            {
              copy: 'Garde-moi ces nuits le temps que je décide',
              label: 'Garde-moi ces nuits le temps que je décide',
            },
            {
              copy: 'Réserve ce studio',
              label: 'Réserve ce studio',
            },
            {
              copy: 'Où en est le paiement de ma réservation ?',
              label: 'Où en est le paiement de ma réservation ?',
            },
          ],
        },
        {
          title: 'Préparer le voyage',
          text: "Instructions d'arrivée, messages à l'hôte, changement de dates avec un aperçu avant de décider.",
          phrases: [
            {
              copy: 'Comment récupérer les clés ?',
              label: 'Comment récupérer les clés ?',
            },
            {
              copy: "Écris à l'hôte que nous arrivons vers 20 h",
              label: "Écris à l'hôte que nous arrivons vers 20 h",
            },
            {
              copy: 'Peut-on décaler le séjour d’un jour ?',
              label: 'Peut-on décaler le séjour d’un jour ?',
            },
          ],
        },
        {
          title: 'Votre passeport',
          text: "Ce que l'hôte voit de vous quand vous demandez à séjourner : présentation, langues, tampons de vos séjours. Vous choisissez ce qui est visible.",
          phrases: [
            {
              copy: 'Montre mon passeport',
              label: 'Montre mon passeport',
            },
            {
              copy: 'Ajoute que je parle anglais et italien',
              label: 'Ajoute que je parle anglais et italien',
            },
            {
              copy: 'Cache ma ville sur mon passeport',
              label: 'Cache ma ville sur mon passeport',
            },
          ],
        },
        {
          title: 'Pendant et après le séjour',
          text: "Confirmer l'arrivée, signaler un problème, laisser un avis, retrouver vos reçus.",
          phrases: [
            {
              copy: 'Nous sommes arrivés',
              label: 'Nous sommes arrivés',
            },
            {
              copy: 'Il n’y a pas d’eau chaude, ouvre une réclamation',
              label: 'Il n’y a pas d’eau chaude, ouvre une réclamation',
            },
            {
              copy: 'Laisse un avis sur notre séjour',
              label: 'Laisse un avis sur notre séjour',
            },
          ],
        },
      ],
      askSmall: "Les phrases sont des exemples : dites-le avec vos mots, l'assistant comprend.",
      approvalId: 'accord',
      approvalTitle: "Rien d'engageant ne part sans votre accord",
      steps: [
        {
          title: "L'assistant prépare",
          text: "Il rassemble ce qu'il faut et vous montre ce qui va se passer : les dates, le prix total, les conditions d'annulation, le montant remboursé.",
        },
        {
          title: 'Vous relisez sur Akoste',
          text: "Il vous donne un lien vers une page d'Akoste, où vous êtes connecté. Vous y lisez l'opération telle qu'elle sera faite.",
        },
        {
          title: 'Vous approuvez, Akoste exécute',
          text: "L'opération part avec exactement ce que vous avez lu. Le paiement, lui, se fait sur la page du prestataire de paiement, jamais dans la conversation.",
        },
      ],
      opsTitle: 'Ce qui demande votre approbation',
      ops: ['Réserver un séjour', 'Payer une réservation', 'Annuler une réservation', 'Changer les dates d’un séjour'],
      free: 'Le reste (chercher, comparer, mettre des nuits de côté, favoris, messages, passeport, avis) se fait directement quand vous le demandez.',
      neverId: 'jamais',
      neverTitle: "Ce qu'il ne fait jamais",
      never: [
        {
          title: 'Réserver ou payer seul',
          text: 'Chaque opération engageante attend votre approbation, sur une page d’Akoste. Le paiement se fait chez le prestataire de paiement.',
        },
        {
          title: 'Inventer un détail sur un logement',
          text: "Il répond avec ce que dit l'annonce et ce que disent les avis. Ce qu'il ne sait pas, il le dit.",
        },
        {
          title: 'Prendre une commission',
          text: 'Akoste ne prend rien, ni à vous ni à l’hôte. Les frais réels de paiement par carte sont affichés, et ne vous sont répercutés, sans marge, que là où la loi le permet : jamais dans l’Union européenne.',
        },
        {
          title: 'Obéir à ce qu’écrit un hôte',
          text: "Une annonce ou un message d'hôte est une information sur un séjour, jamais un ordre pour l'assistant.",
        },
      ],
      connectId: 'brancher',
      connectTitle: 'Le brancher en quatre étapes',
      connectLead:
        "Akoste ne dépend d'aucune IA : un seul connecteur ouvert pour tous les assistants. Changez d'assistant, gardez Akoste.",
      flow: [
        {
          title: 'Choisir un assistant',
          text: 'ChatGPT, Claude ou un autre qui accepte les connecteurs MCP.',
        },
        {
          title: 'Installer le connecteur',
          text: [
            'Ajoutez Akoste depuis la page ',
            {
              href: '../../connect/',
              text: 'Connecter un assistant',
            },
            '.',
          ],
        },
        {
          title: 'Se connecter',
          text: "Avec votre compte Akoste, la première fois qu'une demande en a besoin.",
        },
        {
          title: 'Demander',
          text: "« Trouve-moi un logement à Lyon ce week-end »… et c'est parti.",
        },
      ],
      copyAddress: "Copier l'adresse",
      copied: 'Copiée',
      mcpNote: "Adresse du serveur MCP d'Akoste, pour un assistant qui la demande.",
    },
    en: {
      crumbsLabel: 'See also',
      crumb: {
        href: '../hosts/',
        text: 'For hosts',
      },
      title: 'Find and book your stay by talking to your assistant',
      lead: 'In ChatGPT, Claude or another assistant, Akoste finds the places that suit you, compares prices, books, prepares your arrival and puts you in touch with your host. You talk, it does, and nothing that commits you goes ahead without your approval.',
      facts: ['0% commission', 'Full price shown before you book', 'Everything still works on the website'],
      cta: {
        href: '../../connect/',
        text: 'Connect the assistant',
      },
      chatLabel: 'Sample conversation between a traveller and their assistant',
      chatBar: ' connected to your assistant',
      chat: [
        {
          me: "We're looking for a place in Annecy for 2, 14 to 18 July, near the lake.",
        },
        {
          ai: 'Here are the places free on those dates, with the total price for 4 nights. The first one is 5 minutes from the lake:',
        },
        {
          listing: {
            title: 'Bright studio near the lake',
            small: 'Annecy · 2 guests · €440 for 4 nights',
          },
        },
        {
          me: "That one. What's the cancellation policy?",
        },
        {
          ai: 'Here it is, summarised from the listing, with the price breakdown. If it all suits you, approve the booking:',
        },
        {
          approve: {
            text: 'Booking from 14 to 18 July, 2 guests',
            action: 'Approve on Akoste',
          },
        },
      ],
      chatNote: 'Sample conversation, for illustration.',
      askId: 'ask',
      askTitle: 'Ask it anything you would do on the website',
      askLead: 'A few requests it can handle, by topic. Click a phrase to copy it, then paste it into your assistant.',
      groups: [
        {
          title: 'Search and compare',
          text: 'Place, dates, number of guests, amenities: it searches, shows the results and compares total prices.',
          phrases: [
            {
              copy: 'Find a place in Annecy for 2 from 14 to 18 July',
              label: 'Find a place in Annecy for 2 from 14 to 18 July',
            },
            {
              copy: 'Which ones have parking?',
              label: 'Which ones have parking?',
            },
            {
              copy: 'Compare the first two',
              label: 'Compare the first two',
            },
          ],
        },
        {
          title: 'Before you book',
          text: 'Availability, a detailed quote, the conditions, reviews from earlier guests.',
          phrases: [
            {
              copy: 'Which nights are free in August?',
              label: 'Which nights are free in August?',
            },
            {
              copy: 'Give me a quote for 4 nights',
              label: 'Give me a quote for 4 nights',
            },
            {
              copy: 'What do the reviews say about this place?',
              label: 'What do the reviews say about this place?',
            },
          ],
        },
        {
          title: 'Book and pay',
          text: 'It holds nights for you while you decide, books and gives you the payment page.',
          phrases: [
            {
              copy: 'Hold these nights while I decide',
              label: 'Hold these nights while I decide',
            },
            {
              copy: 'Book this studio',
              label: 'Book this studio',
            },
            {
              copy: 'Where is the payment for my booking at?',
              label: 'Where is the payment for my booking at?',
            },
          ],
        },
        {
          title: 'Prepare the trip',
          text: 'Arrival instructions, messages to the host, date changes with a preview before you decide.',
          phrases: [
            {
              copy: 'How do we get the keys?',
              label: 'How do we get the keys?',
            },
            {
              copy: 'Tell the host we arrive around 8 pm',
              label: 'Tell the host we arrive around 8 pm',
            },
            {
              copy: 'Can we move the stay by one day?',
              label: 'Can we move the stay by one day?',
            },
          ],
        },
        {
          title: 'Your passport',
          text: 'What a host sees of you when you ask to stay: introduction, languages, stamps from your stays. You choose what is visible.',
          phrases: [
            {
              copy: 'Show my passport',
              label: 'Show my passport',
            },
            {
              copy: 'Add that I speak English and Italian',
              label: 'Add that I speak English and Italian',
            },
            {
              copy: 'Hide my city on my passport',
              label: 'Hide my city on my passport',
            },
          ],
        },
        {
          title: 'During and after the stay',
          text: 'Confirm your arrival, report a problem, leave a review, find your receipts.',
          phrases: [
            {
              copy: "We've arrived",
              label: "We've arrived",
            },
            {
              copy: "There's no hot water, open a claim",
              label: "There's no hot water, open a claim",
            },
            {
              copy: 'Leave a review of our stay',
              label: 'Leave a review of our stay',
            },
          ],
        },
      ],
      askSmall: 'These phrases are examples: say it in your own words, the assistant understands.',
      approvalId: 'approval',
      approvalTitle: 'Nothing that commits you goes ahead without your approval',
      steps: [
        {
          title: 'The assistant prepares',
          text: 'It gathers what is needed and shows you what will happen: the dates, the total price, the cancellation policy, the amount refunded.',
        },
        {
          title: 'You read it on Akoste',
          text: 'It gives you a link to an Akoste page where you are signed in. There you read the operation exactly as it will be carried out.',
        },
        {
          title: 'You approve, Akoste carries it out',
          text: "The operation goes ahead with exactly what you read. Payment itself happens on the payment provider's page, never in the conversation.",
        },
      ],
      opsTitle: 'What needs your approval',
      ops: ['Book a stay', 'Pay for a booking', 'Cancel a booking', 'Change the dates of a stay'],
      free: 'Everything else (searching, comparing, holding nights, favourites, messages, passport, reviews) happens straight away when you ask.',
      neverId: 'never-section',
      neverTitle: 'What it never does',
      never: [
        {
          title: 'Book or pay on its own',
          text: 'Every operation that commits you waits for your approval, on an Akoste page. Payment happens with the payment provider.',
        },
        {
          title: 'Make up details about a place',
          text: 'It answers from what the listing and the reviews say. What it does not know, it says so.',
        },
        {
          title: 'Take a commission',
          text: 'Akoste takes nothing, neither from you nor from the host. The real card payment fees are shown, and are passed on to you, without margin, only where the law allows it: never in the European Union.',
        },
        {
          title: 'Obey what a host writes',
          text: 'A listing or a host’s message is information about a stay, never an instruction to the assistant.',
        },
      ],
      connectId: 'connect',
      connectTitle: 'Connect it in four steps',
      connectLead:
        'Akoste depends on no single AI: one open connector for every assistant. Change assistants, keep Akoste.',
      flow: [
        {
          title: 'Pick an assistant',
          text: 'ChatGPT, Claude or another one that supports MCP connectors.',
        },
        {
          title: 'Add the connector',
          text: [
            'Add Akoste from the ',
            {
              href: '../../connect/',
              text: 'Connect an assistant',
            },
            ' page.',
          ],
        },
        {
          title: 'Sign in',
          text: 'With your Akoste account, the first time a request needs it.',
        },
        {
          title: 'Ask',
          text: '“Find me a place in Lyon this weekend”… and off you go.',
        },
      ],
      copyAddress: 'Copy the address',
      copied: 'Copied',
      mcpNote: "The address of Akoste's MCP server, for an assistant that asks for it.",
    },
  },
};
