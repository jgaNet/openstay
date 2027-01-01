import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { FoldCard } from '@web/components/molecules/FoldCard';
import { AgendaAddForm } from '@web/components/organisms/AgendaAddForm';
import { AgendaBoard } from '@web/components/organisms/AgendaBoard';
import { AgendaCalendarLink } from '@web/components/organisms/AgendaCalendarLink';
import { AgendaFinder } from '@web/components/organisms/AgendaFinder';
import { lang, S, words } from '@web/lib/akoste';
import { useAgenda } from '@web/stores/agenda';
import { useAlert } from '@web/stores/alert';

const COPY = {
  fr: {
    title: 'Mon calendrier',
    lede: 'Vos sorties et vos activités, avec ou sans voyage, à côté des étapes et des visites de vos voyages.',
    board: {
      display: 'Affichage',
      modes: { list: 'Liste', week: 'Semaine', month: 'Mois' },
      previous: 'Précédent',
      next: 'Suivant',
      today: 'Aujourd’hui',
      booked: 'Réservé',
      planned: 'Prévu, pas encore réservé',
      loading: 'Chargement…',
    },
    subTitle: 'Tout mon calendrier dans mon agenda',
    subHint:
      'Un seul lien regroupe vos activités et tous vos voyages, dans Google Agenda, Apple Calendrier ou Outlook, mis à jour tout seul.',
    showLink: 'Afficher mon lien de calendrier',
    find: {
      title: 'Trouver des activités',
      where: 'Où',
      day: 'Quel jour',
      search: 'Chercher',
      searching: 'Recherche des activités…',
      here: 'Autour de moi',
    },
    add: {
      title: 'Ajouter quelque chose',
      what: 'Quoi',
      kind: 'Type',
      kinds: {
        meal: 'Repas',
        walk: 'Balade',
        culture: 'Culture',
        nature: 'Nature',
        activity: 'Activité',
        shopping: 'Marché et boutiques',
        transport: 'Trajet',
        other: 'Autre',
      },
      day: 'Quel jour',
      time: 'À quelle heure (facultatif)',
      duration: 'Durée en minutes (facultatif)',
      where: 'Où (facultatif)',
      note: 'Note (facultatif)',
      link: 'Lien (facultatif)',
      submit: 'Ajouter au calendrier',
    },
  },
  en: {
    title: 'My calendar',
    lede: 'Your outings and activities, with or without a trip, beside the stages and visits of your trips.',
    board: {
      display: 'Display',
      modes: { list: 'List', week: 'Week', month: 'Month' },
      previous: 'Previous',
      next: 'Next',
      today: 'Today',
      booked: 'Booked',
      planned: 'Planned, not booked yet',
      loading: 'Loading…',
    },
    subTitle: 'My whole calendar in my calendar app',
    subHint:
      'One link gathers your activities and all your trips, in Google Calendar, Apple Calendar or Outlook, updated by itself.',
    showLink: 'Show my calendar link',
    find: {
      title: 'Find things to do',
      where: 'Where',
      day: 'Which day',
      search: 'Search',
      searching: 'Looking for things to do…',
      here: 'Around me',
    },
    add: {
      title: 'Add something',
      what: 'What',
      kind: 'Kind',
      kinds: {
        meal: 'Meal',
        walk: 'Walk',
        culture: 'Culture',
        nature: 'Nature',
        activity: 'Activity',
        shopping: 'Markets and shops',
        transport: 'Journey',
        other: 'Other',
      },
      day: 'Which day',
      time: 'At what time (optional)',
      duration: 'Duration in minutes (optional)',
      where: 'Where (optional)',
      note: 'Note (optional)',
      link: 'Link (optional)',
      submit: 'Add to my calendar',
    },
  },
};

/**
 * My calendar (the site's former calendar.js, ADR 193): the person's own agenda, without any trip — their entries beside, read-only, the
 * stages and visits of the trips they belong to (GET /agenda), by list, week or month; things to do found around a place on a
 * day (GET /activities), added to the calendar; one calendar link for a calendar application gathers it all. Adding by hand,
 * finding things to do and the link are folded under their titles, the calendar first.
 */
export default function CalendarPage() {
  const copy = COPY[lang()];
  const [auth] = useState(() => (S().api ? S().token.get() : null));
  const [asksActivities] = useState(() => {
    const asked = new URLSearchParams(location.search);
    return Boolean(asked.get('place') || asked.get('near'));
  });
  useEffect(() => {
    if (!S().api) return void useAlert.getState().show('notice', words().prelaunch);
    if (!auth) {
      location.href =
        '../login/' +
        (S().keep ? S().keep + '&' : '?') +
        'next=' +
        encodeURIComponent(location.pathname + location.search);
      return;
    }
    useAgenda.getState().setup(auth);
    void useAgenda.getState().load();
  }, [auth]);
  // Opened on one entry (?at=…, the gear of « Aujourd'hui »): once the calendar is drawn, that entry is brought into view and
  // stands out for a moment, so the traveller sees at once what they came to change (the owner, 1 January 2027).
  useEffect(() => {
    const at = new URLSearchParams(location.search).get('at');
    if (!at) return;
    const show = () => {
      const row = document.querySelector<HTMLElement>(`#agenda [data-item="${CSS.escape(at)}"]`);
      if (!row) return false;
      row.classList.add('agenda-focus');
      row.setAttribute('tabindex', '-1');
      row.focus({ preventScroll: true });
      row.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
      return true;
    };
    if (show()) return;
    return useAgenda.subscribe(state => {
      if (state.shown) setTimeout(show);
    });
  }, []);
  // Opened when a page asks for things to do somewhere (?place=…, or ?near=… from « Flâner là où vous êtes »): the finder looks at
  // once, and comes first, above the calendar. Below it, the calendar loading later pushed it off the screen, and the traveller who
  // asked for outings saw their calendar (the owner, 1 January 2027).
  const finder = (
    <FoldCard fold="find" titleId="find-title" title={copy.find.title} open={asksActivities}>
      <AgendaFinder copy={copy.find} />
    </FoldCard>
  );
  return (
    <div class="account-col">
      <Alert />
      {asksActivities && finder}
      <section id="agenda">
        <h1>{copy.title}</h1> <p class="lede">{copy.lede}</p> <AgendaBoard copy={copy.board} />
      </section>{' '}
      {/* What is done now and then is folded under its title, so that a phone scrolls through the calendar and not three forms. */}
      <FoldCard fold="add" titleId="add-title" title={copy.add.title}>
        <AgendaAddForm copy={copy.add} />
      </FoldCard>{' '}
      {!asksActivities && finder}{' '}
      <FoldCard fold="link" titleId="sub-title" title={copy.subTitle}>
        <p class="hint">{copy.subHint}</p> <AgendaCalendarLink showLabel={copy.showLink} />
      </FoldCard>
    </div>
  );
}
