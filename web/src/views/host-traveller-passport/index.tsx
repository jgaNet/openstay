import { useEffect, useState } from 'preact/hooks';

import { StampList, stampDay, type StampWords } from '@web/components/molecules/StampList';
import { PassportCardBody, passportName, type CardWords } from '@web/components/organisms/PassportCardBody';
import type { Passport } from '@web/stores/passport';
import { akosteView, type Kit, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * Akoste's traveller passport as a host reads it, an MCP Apps view (ADR 145, ADR 135, ADR 232): the passport
 * show_traveller_passport answers for a host of one of the traveller's requests or bookings — the name and the initial and the
 * visas always, each other element only when the traveller shows it — with the stamps of their completed stays and the reviews
 * hosts left on them (get_guest_reviews, read through the host). Presentation only: every value is the one Akoste answered, the
 * photo inline as the tool answered it, text the traveller wrote is shown as text, and a refusal is named by its rule. The card and
 * the stamps are the site's passport's own (PassportCardBody, StampList), in the view's words.
 */
interface Words extends ViewTexts {
  title: string;
  kicker: string;
  noName: string;
  photoAlt: string;
  visaEmail: string;
  visaTwoFactor: string;
  notYet: string;
  speaks: string;
  since: (month: string) => string;
  stamps: string;
  welcome: string;
  appreciations: Record<string, string>;
  noStamps: string;
  reviews: string;
  noReviews: string;
  noReviewsRead: string;
  rating: (average: number, count: number) => string;
  note: string;
  write: string;
  ask: { write: (name: string) => string };
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement du passeport…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Passeport actualisé.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé',
    failed: 'L’opération n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: 'Passeport du voyageur',
    kicker: 'PASSEPORT AKOSTE',
    noName: 'Voyageur Akoste',
    photoAlt: 'Photo du voyageur',
    visaEmail: 'E-mail vérifié',
    visaTwoFactor: 'Double authentification',
    notYet: 'pas encore',
    speaks: 'Parle',
    since: month => `Voyage avec Akoste depuis ${month}`,
    stamps: 'Tampons',
    welcome: 'Bienvenue',
    appreciations: {
      exemplary: 'Exemplaire',
      careful: 'Soin du logement',
      spotless: 'Impeccable',
      quiet: 'Tout en discrétion',
      'follows-house-rules': 'Règles respectées',
      'on-time': 'Toujours à l’heure',
      'great-communicator': 'Communication au top',
      'easy-going': 'Flexible',
      'self-sufficient': 'Autonome',
      warm: 'Plein de chaleur',
      fun: 'Fun',
      'bon-vivant': 'Bon vivant',
      curious: 'Curiosité',
      thoughtful: 'Plein d’attentions',
      'welcome-back': 'Bienvenue à nouveau',
      'lovely-family': 'Famille au top',
    },
    noStamps: 'Aucun tampon de séjour montré.',
    reviews: 'Avis des hôtes',
    noReviews: 'Pas encore d’avis d’hôte.',
    noReviewsRead: 'Les avis des hôtes n’ont pas pu être lus.',
    rating: (average, count) => `${average.toLocaleString('fr', { maximumFractionDigits: 1 })} / 5 · ${count} avis`,
    note: 'Ce que le voyageur a écrit est montré tel quel. Le voyageur choisit ce qu’il montre, hors prénom, visas et tampon de bienvenue, daté du jour où il a été apposé.',
    write: 'Écrire au voyageur',
    ask: { write: name => `Je voudrais écrire à ${name}, le voyageur de ce passeport.` },
  },
  en: {
    loading: 'Loading the passport…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Passport refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused',
    failed: 'The operation did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: 'Traveller passport',
    kicker: 'AKOSTE PASSPORT',
    noName: 'Akoste traveller',
    photoAlt: 'The traveller’s photo',
    visaEmail: 'Email verified',
    visaTwoFactor: 'Two-factor authentication',
    notYet: 'not yet',
    speaks: 'Speaks',
    since: month => `Travelling with Akoste since ${month}`,
    stamps: 'Stamps',
    welcome: 'Welcome',
    appreciations: {
      exemplary: 'Exemplary',
      careful: 'Careful',
      spotless: 'Spotless',
      quiet: 'Quiet',
      'follows-house-rules': 'Follows the house rules',
      'on-time': 'On time',
      'great-communicator': 'Great communicator',
      'easy-going': 'Easy-going',
      'self-sufficient': 'Self-sufficient',
      warm: 'Warm',
      fun: 'Fun',
      'bon-vivant': 'Bon vivant',
      curious: 'Curious',
      thoughtful: 'Thoughtful',
      'welcome-back': 'Welcome back anytime',
      'lovely-family': 'Lovely family',
    },
    noStamps: 'No stay stamp shown.',
    reviews: 'Reviews by hosts',
    noReviews: 'No review by a host yet.',
    noReviewsRead: 'The reviews by hosts could not be read.',
    rating: (average, count) =>
      `${average.toLocaleString('en', { maximumFractionDigits: 1 })} / 5 · ${count} review${count > 1 ? 's' : ''}`,
    note: 'What the traveller wrote is shown as it is. The traveller chooses what they show, apart from the first name, the visas and the welcome stamp, dated the day it was stamped.',
    write: 'Write to the traveller',
    ask: { write: name => `I would like to write to ${name}, the traveller of this passport.` },
  },
};

type Review = { rating: number; comment?: string | null; appreciation?: string | null };

/** An answer drawn anew: its reviews read again, as the vanilla view read them for each answer. */
const answers = new WeakMap<object, number>();
let answered = 0;
const answerKey = (answer: object): number => {
  if (!answers.has(answer)) answers.set(answer, ++answered);
  return answers.get(answer)!;
};

function HostTravellerPassport({ data, kit, refreshed }: ViewProps<Passport, Words>) {
  return <Drawn key={answerKey(data)} p={data} kit={kit} refreshed={refreshed} />;
}

/** The reviews by hosts: a placeholder while they are read, a word when they could not be, the rating and the last five. */
function Reviews({ reviews, t }: { reviews: Review[] | false | null; t: Words }) {
  if (reviews === null) return <div class="skeleton" style="height: 60px" />;
  if (reviews === false) return <p class="muted">{t.noReviewsRead}</p>;
  if (!reviews.length) return <p class="muted">{t.noReviews}</p>;
  const average = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
  return (
    <>
      <p class="rating">{t.rating(average, reviews.length)}</p>
      <ul class="reviews">
        {reviews.slice(0, 5).map(r => (
          <li>
            <strong>{`${'★'.repeat(r.rating)}${'☆'.repeat(Math.max(0, 5 - r.rating))}`}</strong>
            {r.appreciation && t.appreciations[r.appreciation] ? (
              <span class="muted">{` · ${t.appreciations[r.appreciation]}`}</span>
            ) : null}
            {r.comment ? <p>{r.comment}</p> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function Drawn({ p, kit, refreshed }: { p: Passport; kit: Kit<Passport, Words>; refreshed: boolean }) {
  const { t } = kit;
  const lang = document.documentElement.lang || 'fr';
  const [reviews, setReviews] = useState<Review[] | false | null>(null);

  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
    let live = true;
    void kit.call<{ items?: Review[] }>('get_guest_reviews', { travellerId: p.accountId }).then(answer => {
      if (live) setReviews(answer && Array.isArray(answer.items) ? answer.items : false);
    });
    return () => {
      live = false;
    };
  }, []);

  const name = passportName({ ...p, name: p.name ?? null }, t.noName);
  const stamps = Array.isArray(p.stamps) ? p.stamps : [];
  const stampWords: StampWords = { label: t.stamps, welcome: t.welcome, appreciations: t.appreciations };
  const card: CardWords = {
    noName: t.noName,
    photoAlt: t.photoAlt,
    visaEmail: t.visaEmail,
    visaTwoFactor: t.visaTwoFactor,
    visaMissing: t.notYet,
    speaks: t.speaks,
    since: t.since,
  };
  return (
    <>
      <h1>{t.title}</h1>
      <div class="layout">
        <section class="pass" aria-label={t.title}>
          <div class="cover">{t.kicker}</div>
          {/* The host's card: the passport answers only what the traveller shows, so whatever is present is drawn. */}
          <PassportCardBody
            passport={{ ...p, name: p.name ?? null }}
            photoUrl={p.photo && p.photo.dataUrl ? p.photo.dataUrl : null}
            words={card}
            locale={lang}
            look="view"
          />
        </section>
        <div class="side" data-section="reviews">
          <h2>{t.reviews}</h2>
          <Reviews reviews={reviews} t={t} />
        </div>
      </div>
      <h2>{t.stamps}</h2>
      {stamps.length || p.welcome ? (
        <StampList
          stamps={stamps}
          withCountry
          welcome={p.welcome}
          accountId={p.accountId}
          words={stampWords}
          locale={lang}
          day={iso => stampDay(iso, lang)}
        />
      ) : null}
      {stamps.length ? null : <p class="muted">{t.noStamps}</p>}
      <p class="muted">{t.note}</p>
      <Toolbar>
        <button
          type="button"
          data-action="write"
          onClick={async () => kit.status((await kit.message(t.ask.write(name))) ? '' : t.failed)}
        >
          {t.write}
        </button>
      </Toolbar>
    </>
  );
}

akosteView<Passport, Words>({
  appName: 'akoste-host-traveller-passport',
  tool: 'show_traveller_passport',
  texts: TEXTS,
  argsOf: (passport, input) => {
    const accountId = (passport && passport.accountId) || (input && input.accountId);
    return accountId ? { accountId } : null;
  },
  isAnswer: passport =>
    passport && typeof passport.accountId === 'string' && passport.visas && !Array.isArray(passport.shown),
  View: HostTravellerPassport,
});
