import { useState } from 'preact/hooks';

import { MyReservedFeatures, ReservedFeatures } from '@web/components/organisms/ReservedFeatures';
import { lang, S, words } from '@web/lib/akoste';

const COPY = {
  fr: {
    title: 'Fonctionnalités réservées',
    lede: "Akoste est open source : ce qui y est développé l'est pour toute la communauté. Quand un hôte, un hôtel ou un organisateur finance une fonctionnalité dont il a besoin, elle peut lui être réservée un temps, douze mois au plus. À sa date, elle s'ouvre à tous, pour de bon.",
    who: "Qui l'a financée n'est pas dit ici. Le code de chaque fonctionnalité est public dès sa livraison.",
    mine: 'Vos fonctionnalités réservées',
    now: 'Réservées en ce moment',
  },
  en: {
    title: 'Reserved features',
    lede: 'Akoste is open source: what is built for it is built for the whole community. When a host, a hotel or an organiser funds a feature it needs, it may be reserved to them for a time, twelve months at most. On its date it opens to everyone, for good.',
    who: 'Who funded it is not said here. The code of every feature is public from the day it ships.',
    mine: 'Your reserved features',
    now: 'Reserved right now',
  },
};

/** The features reserved now (the site's former features.js): what each does and the day it opens to everyone; signed in, the account's own. */
export default function FeaturesPage() {
  const copy = COPY[lang()];
  const [read, setRead] = useState(false);
  return (
    <div class="account-col">
      <h1>{copy.title}</h1>
      <p class="lede">{copy.lede}</p>
      <p class="muted">{copy.who}</p>
      <MyReservedFeatures start={read} title={copy.mine} />
      <h2>{copy.now}</h2>
      {S().api ? (
        <ReservedFeatures onRead={() => setRead(true)} />
      ) : (
        <div id="reserved">
          <p class="alert notice">{words().prelaunch}</p>
        </div>
      )}
    </div>
  );
}
