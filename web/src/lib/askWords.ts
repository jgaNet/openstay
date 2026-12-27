import type { AskMenuCopy, AskWords } from '@web/lib/ask';

/**
 * The words of the request's sentence and of where it is sent, in both languages: the home page's (ADR 236) and the search page's,
 * which says the same sentence (and, in `more`, what a search asks beyond it).
 */
export const ASK_WORDS: Record<'fr' | 'en', AskWords> = {
  fr: {
    lang: 'fr',
    sentence: 'Votre demande',
    lead: 'Je cherche',
    forW: 'pour',
    names: { kind: 'Ce que vous cherchez', place: 'Où', dates: 'Quand', guests: 'Voyageurs', budget: 'Prix max la nuit' }, // prettier-ignore
    kinds: { all: 'Un logement', homes: 'Une maison ou un appartement', hotels: "Une chambre d'hôtel", free: 'Un accueil gratuit' }, // prettier-ignore
    placeLabel: 'Une ville ou une région',
    placeHint: 'Ou toute votre demande en une phrase.',
    checkIn: 'Arrivée',
    checkOut: 'Départ',
    budgetLabel: 'Prix max la nuit (€)',
    anyPrice: 'À tout prix',
    apply: 'OK',
    clear: 'Sans dates',
    cancel: 'Annuler',
    remove: 'Retirer\u00a0: {t}',
  },
  en: {
    lang: 'en',
    sentence: 'Your request',
    lead: "I'm looking for",
    forW: 'for',
    names: { kind: 'What you are looking for', place: 'Where', dates: 'When', guests: 'Guests', budget: 'Max price a night' }, // prettier-ignore
    kinds: { all: 'A place to stay', homes: 'A house or a flat', hotels: 'A hotel room', free: 'A free stay' },
    placeLabel: 'A town or a region',
    placeHint: 'Or your whole request in one sentence.',
    checkIn: 'Check-in',
    checkOut: 'Check-out',
    budgetLabel: 'Max price a night (€)',
    anyPrice: 'Any price',
    apply: 'OK',
    clear: 'No dates',
    cancel: 'Cancel',
    remove: 'Remove: {t}',
  },
};

export const ASK_MENU: Record<'fr' | 'en', AskMenuCopy> = {
  fr: {
    go: 'Demander',
    label: 'Où demander',
    items: [
      { dest: 'akoste', text: 'Sur Akoste', note: '· la recherche' },
      { dest: 'chatgpt', text: 'Dans ChatGPT' },
      { dest: 'claude', text: 'Dans Claude' },
    ],
    addChatgpt: 'Ajouter Akoste à ChatGPT',
    connect: 'Brancher Akoste à votre assistant',
    chatgpt: '@Akoste ',
    claude: 'Avec Akoste\u00a0: ',
  },
  en: {
    go: 'Ask',
    label: 'Where to ask',
    items: [
      { dest: 'akoste', text: 'On Akoste', note: '· search' },
      { dest: 'chatgpt', text: 'In ChatGPT' },
      { dest: 'claude', text: 'In Claude' },
    ],
    addChatgpt: 'Add Akoste to ChatGPT',
    connect: 'Connect Akoste to your assistant',
    chatgpt: '@Akoste ',
    claude: 'With Akoste: ',
  },
};

/** Examples of requests (the home page writes the same under its sentence, in its HTML): their words, and what each says. */
export const ASK_EXAMPLES: Record<'fr' | 'en', { label: string; list: [string, string][] }> = {
  fr: {
    label: 'Exemples de demandes',
    list: [
      ['Lisbonne ou Porto ce week-end', "Une chambre d'hôtel à Lisbonne ou à Porto ce week-end, à moins de 90 €"],
      ['Une semaine en juillet en Bretagne', 'Une maison en Bretagne pour 5, une semaine en juillet, avec le chien'],
      ["Autour d'Annecy", "Une maison à 50 km autour d'Annecy, 4 nuits en juillet, pour 4"],
      ['Chalet dans les Alpes', 'Un chalet dans les Alpes du 20 au 27 février pour 6'],
      ['Accueil gratuit à Porto', 'Un accueil gratuit à Porto pour 1, 3 nuits'],
    ],
  },
  en: {
    label: 'Example requests',
    list: [
      ['Lisbon or Porto this weekend', 'A hotel room in Lisbon or Porto this weekend, under €90'],
      ['A week in July in Brittany', 'A house in Brittany for 5, a week in July, with my dog'],
      ['Around Annecy', 'A house within 50 km of Annecy, 4 nights in July, for 4'],
      ['Chalet in the Alps', 'A chalet in the Alps from 20 to 27 February for 6'],
      ['Free stay in Porto', 'A free stay in Porto for 1, 3 nights'],
    ],
  },
};
