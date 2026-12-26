import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { Alert } from '@web/components/molecules/Alert';
import { HotelEstablishment } from '@web/components/organisms/HotelEstablishment';
import { HotelOpenForm } from '@web/components/organisms/HotelOpenForm';
import { HotelSetup } from '@web/components/organisms/HotelSetup';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useHotels } from '@web/stores/hotels';

const COPY = {
  fr: {
    title: 'Mes établissements',
    lede: "Vos hôtels : l'établissement, ses types de chambre, leurs chambres, leurs prix et leurs nuits.",
  },
  en: {
    title: 'My establishments',
    lede: 'Your hotels: the establishment, its room types, their rooms, their prices and their nights.',
  },
};

/**
 * My establishments (the site's former hotels.js, ADR 109), for an organisation that runs a hotel: the organisation and its trader
 * information first, then each establishment — opened, described, published; its room types, each priced once for all its
 * units, given units, blocked a few units at a time, and read night by night. The page decides nothing: every refusal is the
 * API's rule, by its name, in the page's words.
 */
export default function HotelsPage() {
  const copy = COPY[lang()];
  const T = words();
  const [auth] = useState(() => (S().api ? S().token.get() : null));
  const { setup, list } = useHotels();
  useEffect(() => {
    if (!S().api) return void useAlert.getState().show('notice', T.prelaunch);
    if (!auth) {
      location.href = '../login/' + (S().keep ? S().keep + '&' : '?') + 'next=' + encodeURIComponent(location.pathname);
      return;
    }
    document
      .querySelectorAll('a[data-keep]')
      .forEach(a => a.setAttribute('href', String(a.getAttribute('href')) + S().keep));
    useHotels.getState().init(auth);
    void useHotels.getState().start();
  }, [auth]);
  return (
    <div class="account-col">
      <h1>{copy.title}</h1> <p class="lede">{copy.lede}</p> <Alert />{' '}
      <section class="auth-card" id="setup">
        {setup && <HotelSetup key={setup.read} organisations={setup.organisations} trader={setup.trader} />}
      </section>{' '}
      <div id="list">
        {list.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {list.kind === 'failed' && <p class="alert error">{T.network}</p>}
        {list.kind === 'read' && (
          <Fragment key={list.read}>
            {!list.establishments.length && (
              <div class="empty">
                <p>{T.none}</p>
              </div>
            )}
            {setup && setup.organisations.length > 0 && <HotelOpenForm organisations={setup.organisations} />}
            {list.establishments.map(e => (
              <HotelEstablishment key={e.id} establishment={e} />
            ))}
          </Fragment>
        )}
      </div>
    </div>
  );
}
