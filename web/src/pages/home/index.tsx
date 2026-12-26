import { AskBox } from '@web/components/organisms/ask/AskBox';
import { AskThingsToDo, type AskThingsToDoCopy } from '@web/components/organisms/home/AskThingsToDo';
import { AskTrip, type AskTripCopy } from '@web/components/organisms/home/AskTrip';
import { HomeTabs, type HomeTab } from '@web/components/organisms/home/HomeTabs';
import { lang } from '@web/lib/akoste';
import { today, type AskMenuCopy, type AskWords } from '@web/lib/ask';

type Copy = {
  label: string;
  tabs: Record<HomeTab, string>;
  stay: string;
  words: AskWords;
  menu: AskMenuCopy;
  trip: AskTripCopy;
  todo: AskThingsToDoCopy;
};

const COPY: Record<'fr' | 'en', Copy> = {
  fr: {
    label: 'Que cherchez-vous\u00a0?',
    tabs: { sleep: 'Dormir', trip: 'Voyager', do: 'Que faire' },
    stay: 'Décrivez votre séjour',
    trip: {
      form: 'Décrivez votre voyage',
      lead: 'Je prépare',
      named: 'un voyage, son nom',
      from: 'du',
      to: 'au',
      end: '.',
      name: 'Nom du voyage',
      fromLabel: 'Premier jour',
      toLabel: 'Dernier jour',
      go: 'Créer le voyage',
      examples: 'Exemples de voyages',
      suggestions: [
        { text: 'Lyon → Provence, 10 jours en train', name: 'Lyon → Provence en train', nights: 9 },
        { text: 'Tour de Bretagne en 3 étapes', name: 'Tour de Bretagne', nights: 7 },
        { text: 'Un week-end à deux villes', name: 'Week-end à deux villes', nights: 2 },
      ],
    },
    todo: {
      form: 'Que faire, où et quand',
      lead: 'Que faire',
      at: 'à',
      on: 'le',
      end: '\u00a0?',
      place: 'Une ville',
      placeHolder: 'où\u00a0?',
      dayLabel: 'Quel jour',
      go: 'Voir l’agenda',
      examples: 'Exemples de sorties',
      suggestions: [
        { text: 'Ce week-end à Arles', place: 'Arles', when: 'saturday' },
        { text: 'Aujourd’hui à Lyon', place: 'Lyon', when: 'today' },
        { text: 'Ce week-end autour d’Annecy', place: 'Annecy', when: 'saturday' },
        { text: 'Aujourd’hui à Nantes', place: 'Nantes', when: 'today' },
      ],
    },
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
    label: 'What are you looking for?',
    tabs: { sleep: 'Stay', trip: 'Travel', do: 'Things to do' },
    stay: 'Describe your stay',
    trip: {
      form: 'Describe your trip',
      lead: 'I am preparing',
      named: 'a trip, its name',
      from: 'from',
      to: 'to',
      end: '.',
      name: 'Trip name',
      fromLabel: 'First day',
      toLabel: 'Last day',
      go: 'Create the trip',
      examples: 'Trip examples',
      suggestions: [
        { text: 'Lyon → Provence, 10 days by train', name: 'Lyon → Provence by train', nights: 9 },
        { text: 'Brittany in 3 stages', name: 'Brittany tour', nights: 7 },
        { text: 'A weekend in two towns', name: 'Weekend in two towns', nights: 2 },
      ],
    },
    todo: {
      form: 'What to do, where and when',
      lead: 'What to do',
      at: 'in',
      on: 'on',
      end: '?',
      place: 'A town',
      placeHolder: 'where?',
      dayLabel: 'Which day',
      go: 'See the agenda',
      examples: 'Outing examples',
      suggestions: [
        { text: 'This weekend in Arles', place: 'Arles', when: 'saturday' },
        { text: 'Today in Lyon', place: 'Lyon', when: 'today' },
        { text: 'This weekend around Annecy', place: 'Annecy', when: 'saturday' },
        { text: 'Today in Nantes', place: 'Nantes', when: 'today' },
      ],
    },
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
 * The home page's request (ADR 236): three questions in tabs, drawn in `#home-ask` — where to sleep (the sentence with blanks, its
 * places, where it is sent, its editor; the examples under it and the kinds of stay below the hero, the site's HTML, fill it), a
 * trip to prepare (opens the trips with it filled in) and what to do somewhere (opens the calendar, which finds it). The rest of
 * the page is the site's HTML; install.js, understand.js and examples.js stay loaded.
 */
export default function HomePage() {
  const copy = COPY[lang()];
  return (
    <HomeTabs
      label={copy.label}
      names={copy.tabs}
      panels={{
        sleep: (
          <form class="ask" id="ask" aria-label={copy.stay}>
            <AskBox words={copy.words} menu={copy.menu} />
          </form>
        ),
        trip: <AskTrip copy={copy.trip} today={today} />,
        do: <AskThingsToDo copy={copy.todo} today={today} />,
      }}
    />
  );
}
