import { useCallback, useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { PageTabs } from '@web/components/molecules/PageTabs';
import { PassportCardBody } from '@web/components/organisms/PassportCardBody';
import {
  PassportCarnet,
  PassportDescribe,
  passportLogin,
  PassportPhoto,
  PassportPreferences,
  PassportToggles,
} from '@web/components/organisms/PassportSettings';
import { lang, S, words } from '@web/lib/akoste';
import { siteCardWords, siteStamps } from '@web/lib/passportWords';
import { useAlert } from '@web/stores/alert';
import { usePassport, type Passport } from '@web/stores/passport';

const COPY = {
  fr: {
    title: 'Mon passeport',
    lede: "Ce que voient les hôtes à qui vous demandez un séjour, et votre carnet de voyage. Votre passeport n'est jamais public : aucune page, aucun moteur de recherche ne le montre.",
    preview: 'Aperçu du passeport',
    kicker: 'PASSEPORT AKOSTE',
    cover: "Tel que le voit l'hôte d'une demande ou d'une réservation",
    sees: "Ce que l'hôte voit",
    seesLede:
      "Seulement l'hôte d'une de vos demandes ou réservations. Rien d'autre n'est montré tant que vous ne le choisissez pas.",
    never: 'Vos préférences de voyage ne sont jamais montrées.',
    parts: 'Les parties du passeport',
    tabs: { sees: 'Visibilité', describe: 'Présentation', carnet: 'Tampons', prefs: 'Préférences' },
  },
  en: {
    title: 'My passport',
    lede: 'What the hosts you ask to stay with see, and your travel log. Your passport is never public: no page and no search engine shows it.',
    preview: 'Passport preview',
    kicker: 'AKOSTE PASSPORT',
    cover: 'As the host of a request or a booking sees it',
    sees: 'What the host sees',
    seesLede: 'Only the host of one of your requests or bookings. Nothing else is shown until you choose to show it.',
    never: 'Your travel preferences are never shown.',
    parts: 'The parts of the passport',
    tabs: { sees: 'Visibility', describe: 'About you', carnet: 'Stamps', prefs: 'Preferences' },
  },
};

type Setting = { name: string; label: string };

/**
 * The traveller's passport (the site's former passport.js, ADR 145): the card a host the traveller asked sees, beside what makes it — which
 * elements a host sees, the description, the photo, the stamps of the completed stays, and the travel preferences, never shown.
 * Opened with a traveller's id (passport/#<id>), it is that traveller's passport as the host reads it, and nothing else. The page
 * decides nothing: every value is the API's to refuse, and a refusal is shown in the page's words. What makes the card is cut into four
 * parts shown one at a time (visibility, about you and the photo, the stamps, the preferences), so that a phone scrolls through two
 * screens rather than six.
 */
export default function PassportPage() {
  const T = words();
  const copy = COPY[lang()];
  const configured = Boolean(S().api);
  const show = useAlert(state => state.show);
  const take = usePassport(state => state.take);
  const { passport, photoUrl, rating } = usePassport();
  const [auth] = useState(() => S().token.get());
  const [traveller] = useState(() => decodeURIComponent(location.hash.slice(1)));
  const [settings, setSettings] = useState<Setting[] | null>(null);

  const refresh = useCallback(async () => {
    if (!auth) return;
    const r = await S().call<Passport>('/accounts/me/passport', { auth });
    if (r.status === 401) return void (S().token.clear(), passportLogin());
    if (r.status !== 200 || !r.data) return void show('error', T.network);
    await take(r.data, auth);
  }, [auth, show, take, T]);

  useEffect(() => {
    if (!configured) return void show('notice', T.prelaunch);
    if (!auth) return void passportLogin();
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    const readTraveller = async () => {
      const r = await S().call<Passport>('/accounts/' + encodeURIComponent(traveller) + '/passport', { auth });
      if (r.status === 401) return void (S().token.clear(), passportLogin());
      if (r.status === 403) return void show('error', T.notShared);
      if (r.status === 404) return void show('error', T.travellerNotFound);
      if (r.status !== 200 || !r.data) return void show('error', T.network);
      await take(r.data, auth);
    };
    const readSettings = async () => {
      const r = await S().call<{ settings: Setting[] }[]>('/listing-settings', { language: T.locale.slice(0, 2) });
      if (r.status === 200 && Array.isArray(r.data)) setSettings(r.data.flatMap(family => family.settings));
    };
    (traveller ? readTraveller() : readSettings().then(refresh)).catch(() => show('error', T.network));
    return () => window.removeEventListener('hashchange', reload);
  }, [configured, auth, traveller, refresh, show, take, T]);

  const reading = Boolean(traveller && configured && auth);
  const part = { auth: auth ?? '', refresh, configured, own: !reading };
  return (
    <>
      <h1>{reading ? T.travellerTitle : copy.title}</h1>
      <p class="lede">{reading ? T.travellerLede : copy.lede}</p>
      <Alert />
      <div class="passport-grid">
        <section class="passport-card" aria-label={copy.preview}>
          <div class="pp-cover">
            <span class="kicker">{copy.kicker}</span>
            <p hidden={reading}>{copy.cover}</p>
          </div>
          <PassportCardBody
            passport={passport}
            photoUrl={photoUrl}
            rating={rating}
            words={siteCardWords()}
            locale={T.locale}
            stamps={siteStamps()}
          />
        </section>

        {/* One part at a time, so that a phone scrolls through the card and one part only, never all of them. */}
        <div class="passport-side" hidden={reading}>
          <PageTabs
            label={copy.parts}
            prefix="passport"
            tabs={[
              {
                id: 'sees',
                name: copy.tabs.sees,
                panel: (
                  <section class="auth-card" aria-labelledby="sees-title">
                    <h2 id="sees-title">{copy.sees}</h2>
                    <p class="lede">{copy.seesLede}</p>
                    <PassportToggles {...part} />
                    <p class="muted">{copy.never}</p>
                  </section>
                ),
              },
              {
                id: 'describe',
                name: copy.tabs.describe,
                panel: (
                  <>
                    <PassportDescribe {...part} />
                    <PassportPhoto {...part} />
                  </>
                ),
              },
              { id: 'carnet', name: copy.tabs.carnet, panel: <PassportCarnet own={part.own} /> },
              { id: 'prefs', name: copy.tabs.prefs, panel: <PassportPreferences {...part} settings={settings} /> },
            ]}
          />
        </div>
      </div>
    </>
  );
}
