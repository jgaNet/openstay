import { useEffect, useRef, useState } from 'preact/hooks';

import { StampList, stampDay, type StampWords } from '@web/components/molecules/StampList';
import { PassportCardBody, type CardWords } from '@web/components/organisms/PassportCardBody';
import type { Passport } from '@web/stores/passport';
import { akosteView, type Kit, type Refusal, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * Akoste's traveller passport, an MCP Apps view (ADR 145, ADR 135, ADR 232): the passport show_my_passport answers, as the card a
 * host the traveller asks sees — the name and the initial, the visas, and each element the traveller shows — beside the switches
 * that show or hide each element (set_passport_visibility, through the host, on the person's gesture), the stamps of the completed
 * stays and the travel preferences, which are never shown. Presentation only: every value is the one Akoste answered, the photo
 * inline as the tool answered it, and a refusal is named by its rule. The card and the stamps are the site's passport's own
 * (PassportCardBody, StampList), in the view's words.
 */
const ELEMENTS = ['photo', 'presentation', 'languages', 'city', 'since', 'stamps'] as const;
type Element = (typeof ELEMENTS)[number];

interface Words extends ViewTexts {
  title: string;
  kicker: string;
  noName: string;
  photoAlt: string;
  visaEmail: string;
  visaTwoFactor: string;
  toObtain: string;
  speaks: string;
  since: (month: string) => string;
  hostSees: string;
  hostSeesNote: string;
  elements: Record<Element, string>;
  show: (element: string) => string;
  shownNow: (element: string) => string;
  hiddenNow: (element: string) => string;
  working: string;
  myPhoto: string;
  photoShownState: string;
  photoHiddenState: string;
  showPhoto: string;
  stamps: string;
  welcome: string;
  appreciations: Record<string, string>;
  noStamps: string;
  preferences: string;
  noPreferences: string;
  party: (adults: number, children: number) => string;
  partyLabel: string;
  pet: string;
  yes: string;
  no: string;
  settings: string;
  currency: string;
  eachOwn: string;
  edit: string;
  ask: { edit: string };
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
    title: 'Mon passeport',
    kicker: 'PASSEPORT AKOSTE',
    noName: 'Voyageur Akoste',
    photoAlt: 'Photo du voyageur',
    visaEmail: 'E-mail vérifié',
    visaTwoFactor: 'Double authentification',
    toObtain: 'à obtenir',
    speaks: 'Parle',
    since: month => `Voyage avec Akoste depuis ${month}`,
    hostSees: 'Ce que l’hôte voit',
    hostSeesNote:
      'Seulement l’hôte d’une de vos demandes ou réservations. Le prénom, les visas, le tampon de bienvenue et les avis des hôtes sont toujours montrés.',
    elements: {
      photo: 'Photo',
      presentation: 'Présentation',
      languages: 'Langues',
      city: 'Ville',
      since: 'Voyageur depuis',
      stamps: 'Tampons',
    },
    show: element => `Montrer à l’hôte : ${element}`,
    shownNow: element => `${element} : montré à l’hôte.`,
    hiddenNow: element => `${element} : caché à l’hôte.`,
    working: 'Enregistrement…',
    myPhoto: 'Votre photo',
    photoShownState: 'Montrée aux hôtes à qui vous faites une demande.',
    photoHiddenState: 'Cachée aux hôtes : ils voient votre initiale.',
    showPhoto: 'Montrer ma photo aux hôtes',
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
    noStamps: 'Pas encore de tampon de séjour : le premier arrive à la fin du premier séjour.',
    preferences: 'Préférences de voyage (privées)',
    noPreferences: 'Aucune préférence enregistrée.',
    party: (adults, children) =>
      `${adults} adulte${adults > 1 ? 's' : ''}${children ? `, ${children} enfant${children > 1 ? 's' : ''}` : ''}`,
    partyLabel: 'Voyageurs',
    pet: 'Animal',
    yes: 'Oui',
    no: 'Non',
    settings: 'Ce que je cherche',
    currency: 'Devise',
    eachOwn: 'Celle de chaque logement',
    edit: 'Modifier ma présentation',
    ask: { edit: 'Je voudrais modifier la présentation de mon passeport Akoste.' },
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
    title: 'My passport',
    kicker: 'AKOSTE PASSPORT',
    noName: 'Akoste traveller',
    photoAlt: 'The traveller’s photo',
    visaEmail: 'Email verified',
    visaTwoFactor: 'Two-factor authentication',
    toObtain: 'to obtain',
    speaks: 'Speaks',
    since: month => `Travelling with Akoste since ${month}`,
    hostSees: 'What the host sees',
    hostSeesNote:
      'Only the host of one of your requests or bookings. The first name, the visas, the welcome stamp and the reviews by hosts are always shown.',
    elements: {
      photo: 'Photo',
      presentation: 'About',
      languages: 'Languages',
      city: 'City',
      since: 'Travelling since',
      stamps: 'Stamps',
    },
    show: element => `Show the host: ${element}`,
    shownNow: element => `${element}: shown to the host.`,
    hiddenNow: element => `${element}: hidden from the host.`,
    working: 'Saving…',
    myPhoto: 'Your photo',
    photoShownState: 'Shown to the hosts you ask to stay with.',
    photoHiddenState: 'Hidden from hosts: they see your initial.',
    showPhoto: 'Show my photo to hosts',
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
    noStamps: 'No stay stamp yet: the first comes at the end of the first stay.',
    preferences: 'Travel preferences (private)',
    noPreferences: 'No preference saved.',
    party: (adults, children) =>
      `${adults} adult${adults > 1 ? 's' : ''}${children ? `, ${children} child${children > 1 ? 'ren' : ''}` : ''}`,
    partyLabel: 'Travellers',
    pet: 'Pet',
    yes: 'Yes',
    no: 'No',
    settings: 'What I look for',
    currency: 'Currency',
    eachOwn: 'Each place’s own',
    edit: 'Edit my presentation',
    ask: { edit: 'I would like to change the presentation of my Akoste passport.' },
  },
};

/** The passport as show_my_passport answers it: the traveller's own, with what it shows. */
type Own = Passport & { shown: string[] };

/** An answer drawn anew: the view starts from it as the vanilla view did, its switches neither busy nor refused. */
const answers = new WeakMap<object, number>();
let answered = 0;
const answerKey = (answer: object): number => {
  if (!answers.has(answer)) answers.set(answer, ++answered);
  return answers.get(answer)!;
};

function TravellerPassport({ data, kit, refreshed }: ViewProps<Own, Words>) {
  return <Drawn key={answerKey(data)} answer={data} kit={kit} refreshed={refreshed} />;
}

function Drawn({ answer, kit, refreshed }: { answer: Own; kit: Kit<Own, Words>; refreshed: boolean }) {
  const { t } = kit;
  const lang = document.documentElement.lang || 'fr';
  const [passport, setPassport] = useState<Own>(answer);
  const [busy, setBusy] = useState<Element | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const focusAfter = useRef<Element | null>(null);

  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
  }, []);
  // The switch the person used, given the focus back once it is enabled again.
  useEffect(() => {
    if (busy !== null || !focusAfter.current) return;
    document.querySelector<HTMLElement>(`[data-element="${focusAfter.current}"]`)?.focus();
    focusAfter.current = null;
  });

  async function flip(element: Element) {
    const on = !passport.shown.includes(element);
    setBusy(element);
    setRefusal(null);
    kit.status(t.working);
    const outcome = await kit.command<Own>('set_passport_visibility', { shown: { [element]: on } });
    const refused = outcome.refusal ?? null;
    if (!refused && outcome.data && Array.isArray(outcome.data.shown)) setPassport(outcome.data);
    setRefusal(refused);
    focusAfter.current = element;
    setBusy(null);
    kit.status(
      refused ? `${t.refused}${t.colon}${refused.error}` : (on ? t.shownNow : t.hiddenNow)(t.elements[element]),
    );
  }

  const p = passport;
  const prefs = p.preferences;
  const photo = p.photo && p.photo.dataUrl ? p.photo.dataUrl : null;
  const stampWords: StampWords = { label: t.stamps, welcome: t.welcome, appreciations: t.appreciations };
  const day = (iso: string) => stampDay(iso, lang);
  const card: CardWords = {
    noName: t.noName,
    photoAlt: t.photoAlt,
    visaEmail: t.visaEmail,
    visaTwoFactor: t.visaTwoFactor,
    visaMissing: t.toObtain,
    speaks: t.speaks,
    since: t.since,
  };
  const photoShown = p.shown.includes('photo');
  return (
    <>
      <h1>{t.title}</h1>
      {refusal ? (
        <p class="notice error" role="alert">
          {`${t.refused}${t.colon}${refusal.error}`}
        </p>
      ) : null}
      <div class="layout">
        <section class="pass" aria-label={t.hostSees}>
          <div class="cover">{t.kicker}</div>
          <PassportCardBody
            passport={p}
            photoUrl={photo}
            words={card}
            locale={lang}
            stamps={{ words: stampWords, day }}
            look="view"
          />
        </section>
        <div class="side">
          {/* The traveller always sees their own photo, shown to hosts or not: the card is the host's view, and would show the initial alone. */}
          {photo ? (
            <div class="own-photo" data-photo={photoShown ? 'shown' : 'hidden'}>
              <img class="face" src={photo} alt={t.myPhoto} />
              <div>
                <p class="muted">{photoShown ? t.photoShownState : t.photoHiddenState}</p>
                {photoShown ? null : (
                  <button
                    type="button"
                    data-action="show-photo"
                    disabled={busy !== null}
                    onClick={() => void flip('photo')}
                  >
                    {t.showPhoto}
                  </button>
                )}
              </div>
            </div>
          ) : null}
          <h2>{t.hostSees}</h2>
          <p class="muted">{t.hostSeesNote}</p>
          <ul class="switches">
            {ELEMENTS.map(element => (
              <li>
                <span>{t.elements[element]}</span>
                <button
                  type="button"
                  class="switch"
                  data-element={element}
                  aria-pressed={p.shown.includes(element) ? 'true' : 'false'}
                  aria-label={t.show(t.elements[element])}
                  disabled={busy !== null}
                  onClick={() => void flip(element)}
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
      <h2>{t.stamps}</h2>
      {p.stamps.length || p.welcome ? (
        <StampList
          stamps={p.stamps}
          withCountry
          welcome={p.welcome}
          accountId={p.accountId}
          words={stampWords}
          locale={lang}
          day={day}
        />
      ) : null}
      {p.stamps.length ? null : <p class="muted">{t.noStamps}</p>}
      <h2>{t.preferences}</h2>
      {prefs ? (
        <dl class="prefs">
          <dt>{t.partyLabel}</dt>
          <dd>{t.party(prefs.adults, prefs.children)}</dd>
          <dt>{t.pet}</dt>
          <dd>{prefs.pet ? t.yes : t.no}</dd>
          {prefs.settings.length ? (
            <>
              <dt>{t.settings}</dt>
              <dd>{prefs.settings.join(', ')}</dd>
            </>
          ) : null}
          <dt>{t.currency}</dt>
          <dd>{prefs.currency || t.eachOwn}</dd>
        </dl>
      ) : (
        <p class="muted">{t.noPreferences}</p>
      )}
      <Toolbar>
        <button
          type="button"
          data-action="edit"
          onClick={async () => kit.status((await kit.message(t.ask.edit)) ? '' : t.failed)}
        >
          {t.edit}
        </button>
      </Toolbar>
    </>
  );
}

akosteView<Own, Words>({
  appName: 'akoste-traveller-passport',
  tool: 'show_my_passport',
  texts: TEXTS,
  argsOf: () => ({}),
  isAnswer: passport => passport && typeof passport.accountId === 'string' && Array.isArray(passport.shown),
  View: TravellerPassport,
});
