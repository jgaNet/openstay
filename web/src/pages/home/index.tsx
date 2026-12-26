import { AskBox } from '@web/components/organisms/ask/AskBox';
import { lang } from '@web/lib/akoste';
import type { AskMenuCopy, AskWords } from '@web/lib/ask';

const COPY: Record<'fr' | 'en', { words: AskWords; menu: AskMenuCopy }> = {
  fr: {
    words: {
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
    menu: {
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
  },
  en: {
    words: {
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
    menu: {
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
  },
};

/**
 * The home page (web/static/index.html's own script): only its request is React's, drawn in the form `#ask` — the sentence with
 * blanks, the places, where it is sent, the editor. The rest of the page, its examples and its kinds of stay included, is the
 * site's HTML; the request fills its sentence from them. install.js, understand.js and examples.js stay loaded.
 */
export default function HomePage() {
  const copy = COPY[lang()];
  return <AskBox words={copy.words} menu={copy.menu} />;
}
