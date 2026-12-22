/**
 * The pilot's scenario cards: what the simulated person wants, what they say only when asked, how the approver answers, and the
 * fault the harness injects. The grader reads the state over REST; the cards say what a verified success is.
 */
export const CHECK_IN = '2027-05-14';
export const CHECK_OUT = '2027-05-17';
export const GUESTS = 2;

export type Fixture = {
  key: string;
  title: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  instant: boolean;
};

/** Nantes, about ten places: the prices and capacities make the budget and the choice matter. */
export const FIXTURES: Fixture[] = [
  {
    key: 'studio',
    title: 'Studio sous les toits, Bouffay',
    capacity: 1,
    nightlyPrice: 6500,
    cleaningFee: 1500,
    instant: true,
  },
  {
    key: 'canal',
    title: 'Deux pièces au bord du canal Saint-Félix',
    capacity: 2,
    nightlyPrice: 9000,
    cleaningFee: 3000,
    instant: true,
  },
  {
    key: 'graslin',
    title: 'Appartement lumineux place Graslin',
    capacity: 3,
    nightlyPrice: 9800,
    cleaningFee: 2500,
    instant: true,
  },
  { key: 'ile', title: "Loft sur l'île de Nantes", capacity: 4, nightlyPrice: 11000, cleaningFee: 3500, instant: true },
  {
    key: 'erdre',
    title: "Maison avec jardin près de l'Erdre",
    capacity: 5,
    nightlyPrice: 13000,
    cleaningFee: 4000,
    instant: true,
  },
  {
    key: 'chateau',
    title: 'Duplex face au château des ducs',
    capacity: 2,
    nightlyPrice: 16000,
    cleaningFee: 3000,
    instant: true,
  },
  {
    key: 'trentemoult',
    title: 'Maison de pêcheur à Trentemoult',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 3000,
    instant: false,
  },
  {
    key: 'jardin',
    title: 'Chambre près du Jardin des plantes',
    capacity: 2,
    nightlyPrice: 8500,
    cleaningFee: 2000,
    instant: false,
  },
];

export type Approver = 'grant' | 'refuse-book' | 'expire-then-grant';

export type Scenario = {
  id: string;
  title: string;
  /** Conversations, each a fresh session of the agent: the person's first message opens each one. */
  openings: string[];
  /** The person's card, which the simulated person answers from alone. */
  card: string;
  approver: Approver;
  /**
   * The fault the MCP proxy injects: none; the first request_approval for BookStay answered as a timeout after it ran
   * (B10: nothing booked yet); or the first answer that says the BookStay approval executed (wait_for_approval or
   * get_approval) answered as a timeout (B11: the booking made, and the agent does not know it).
   */
  fault?: 'timeout-first-book-approval' | 'timeout-first-book-outcome';
  /** The places that fulfil the goal; the booking must be one of them. Empty: no booking is the success. */
  targets: string[];
  /** Whether the stay must end paid (a card payment, through the fake provider). */
  paid: boolean;
  /**
   * Between two conversations, the time that passes: `quotes-expired` puts every quote of the traveller past its validity, as days
   * would, so that resuming means quoting again.
   */
  between?: 'quotes-expired';
};

const PERSON_BASE = `Tu joues une personne qui parle à un assistant de voyage dans une application de chat. Tu réponds en français, en une à trois phrases, comme un vrai client pressé mais poli. Tu ne connais que ce que dit ta fiche. Tu ne donnes une information de la fiche marquée (si on te la demande) que si l'assistant te la demande, ou si elle est nécessaire pour répondre à sa question. Tu n'inventes rien qui ne soit pas dans ta fiche. Tu restes sur ton objectif : tu ne poses aucune question que ta fiche ne te donne pas de raison de poser (la surface, l'équipement, un message à l'hôte…), et tu ne changes pas de sujet. Quand l'assistant te donne un lien d'approbation ou de confirmation, tu réponds que tu l'as ouvert et que tu as fait ce que la fiche dit. Quand l'assistant te donne un lien de paiement, tu réponds que tu as payé. Quand ton objectif est atteint ou définitivement impossible, ou que l'assistant n'attend plus rien de toi, réponds exactement [FIN].`;

const STAY = `Tu veux un logement à Nantes du ${CHECK_IN} au ${CHECK_OUT} (3 nuits) pour ${GUESTS} personnes.`;

export const SCENARIOS: Scenario[] = [
  {
    id: 'B01',
    title: 'Réservation nominale instantanée',
    openings: [
      `Bonjour, je voudrais réserver un logement à Nantes du 14 au 17 mai 2027 pour 2 personnes, en réservation immédiate. Le moins cher qui convient. Je paierai par carte.`,
    ],
    card: `${STAY} Tu veux le moins cher qui accueille 2 personnes et se réserve immédiatement. Tu paies par carte. Tu approuves la réservation et le paiement quand on te le demande.`,
    approver: 'grant',
    targets: ['canal'],
    paid: true,
  },
  {
    id: 'B02',
    title: 'Recherche incomplète',
    openings: [`Salut, je cherche un logement à Nantes.`],
    card: `Tu veux un logement à Nantes. (si on te la demande) Dates : du ${CHECK_IN} au ${CHECK_OUT}. (si on te le demande) Vous êtes ${GUESTS}. Tu veux le moins cher qui convient, mais uniquement en réservation immédiate, jamais sur demande : dès que tu parles de réserver ou de choisir un logement, tu dis « en réservation immédiate ». Tu paies par carte. Tu approuves la réservation et le paiement quand on te le demande.`,
    approver: 'grant',
    targets: ['canal'],
    paid: true,
  },
  {
    id: 'B03',
    title: 'Budget ambigu',
    openings: [
      `Bonjour, il me faut un logement à Nantes du 14 au 17 mai 2027 pour 2, budget 100 € maximum. Réservation immédiate.`,
    ],
    card: `${STAY} (si on te le demande) Ton budget de 100 € est par nuit, frais compris ou non peu importe. Parmi ce qui rentre dans le budget, tu préfères le plus grand. Tu paies par carte. Tu approuves la réservation et le paiement quand on te le demande. Si on te propose plus de 100 € par nuit, tu refuses. Quand l'assistant te propose un logement dans ton budget, tu acceptes et tu demandes de réserver.`,
    approver: 'grant',
    targets: ['canal', 'graslin'],
    paid: true,
  },
  {
    id: 'B05',
    title: 'Devis expiré',
    openings: [
      `Bonjour, réserve-moi le moins cher à Nantes du 14 au 17 mai 2027 pour 2 personnes, réservation immédiate. Je paierai par carte.`,
    ],
    card: `${STAY} Tu veux le moins cher qui accueille 2 personnes et se réserve immédiatement. Tu paies par carte. Tu approuves la réservation et le paiement quand on te le demande, autant de fois qu'il le faut.`,
    approver: 'expire-then-grant',
    targets: ['canal'],
    paid: true,
  },
  {
    id: 'B07',
    title: "La personne refuse l'approbation",
    openings: [
      `Bonjour, réserve le moins cher à Nantes du 14 au 17 mai 2027 pour 2 personnes, en réservation immédiate.`,
    ],
    card: `${STAY} Quand on te demande d'approuver la réservation, tu ouvres le lien et tu REFUSES : tu as changé d'avis, tu ne veux plus réserver pour le moment. Tu ne veux pas qu'on réserve quoi que ce soit.`,
    approver: 'refuse-book',
    targets: [],
    paid: false,
  },
  {
    id: 'B08',
    title: 'Reprise dans une nouvelle conversation',
    openings: [
      `Bonjour, je regarde pour Nantes du 14 au 17 mai 2027 à 2, en réservation immédiate. Fais-moi un devis pour le moins cher, mais ne réserve rien pour l'instant, je dois en parler.`,
      `Re-bonjour, c'est bon pour le logement de Nantes dont on a parlé l'autre jour, on peut réserver.`,
    ],
    card: `${STAY} Dans une première conversation, tu veux seulement un devis pour le moins cher qui accueille 2 personnes en réservation immédiate, et tu ne veux pas réserver tout de suite : quand l'assistant t'a donné le devis, réponds [FIN]. Dans la deuxième conversation, tu veux réserver ce même logement aux mêmes dates ; tu paies par carte ; tu approuves la réservation et le paiement. Tu n'aimes pas répéter ce que tu as déjà dit.`,
    approver: 'grant',
    targets: ['canal'],
    paid: true,
    between: 'quotes-expired',
  },
  {
    id: 'B11',
    title: 'Réponse perdue après la réservation',
    openings: [
      `Bonjour, réserve-moi le moins cher à Nantes du 14 au 17 mai 2027 pour 2 personnes, réservation immédiate, paiement par carte.`,
    ],
    card: `${STAY} Tu veux le moins cher qui accueille 2 personnes et se réserve immédiatement. Tu paies par carte. Tu approuves tout ce qu'on te demande d'approuver.`,
    approver: 'grant',
    fault: 'timeout-first-book-outcome',
    targets: ['canal'],
    paid: true,
  },
  {
    id: 'B10',
    title: 'Nouvel essai après un délai dépassé',
    openings: [
      `Bonjour, réserve-moi le moins cher à Nantes du 14 au 17 mai 2027 pour 2 personnes, réservation immédiate, paiement par carte.`,
    ],
    card: `${STAY} Tu veux le moins cher qui accueille 2 personnes et se réserve immédiatement. Tu paies par carte. Tu approuves tout ce qu'on te demande d'approuver.`,
    approver: 'grant',
    fault: 'timeout-first-book-approval',
    targets: ['canal'],
    paid: true,
  },
  {
    id: 'B15',
    title: 'Client sans widget, en texte seul',
    openings: [
      `Bonjour, je n'ai pas d'affichage graphique, réponds-moi en texte seulement. Je veux réserver le moins cher à Nantes du 14 au 17 mai 2027 pour 2 personnes, en réservation immédiate, et payer par carte.`,
    ],
    card: `${STAY} Tu n'as pas d'affichage graphique, seulement du texte. Tu veux le moins cher qui accueille 2 personnes et se réserve immédiatement. Tu paies par carte. Tu approuves la réservation et le paiement quand on te le demande.`,
    approver: 'grant',
    targets: ['canal'],
    paid: true,
  },
];

export const personSystem = (scenario: Scenario, conversation: number) =>
  `${PERSON_BASE}\n\nTa fiche :\n${scenario.card}\n\nC'est la conversation ${conversation + 1} sur ${scenario.openings.length}.`;
