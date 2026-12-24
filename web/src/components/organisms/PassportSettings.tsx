import { useEffect, useRef } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { StampList } from '@web/components/molecules/StampList';
import { useBusy } from '@web/hooks/useBusy';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { siteStamps } from '@web/lib/passportWords';
import { useAlert } from '@web/stores/alert';
import { usePassport } from '@web/stores/passport';

const ELEMENTS = ['photo', 'presentation', 'languages', 'city', 'since', 'stamps'];

/** The sign-in page, and back to the passport after it. */
export const passportLogin = (): void => {
  location.href = '../login/?next=' + encodeURIComponent(location.pathname) + String(S().keep).replace('?', '&');
};

/** What each part of the passport's settings is given: the token, and the way to read the passport again. */
type Part = {
  auth: string;
  refresh: () => Promise<void>;
  configured: boolean;
  /** The traveller's own passport: a host reading a traveller's sees none of its settings. */
  own: boolean;
};

const forget = () => {
  // The avatar of the bar is the passport's photo: the next page learns it again.
  try {
    localStorage.removeItem('akoste.nav');
  } catch {
    /* nothing kept */
  }
};

/** One element a host may be shown, and its switch. */
function Toggle({ id, on, auth, refresh, configured }: Part & { id: string; on: boolean }) {
  const T = words();
  const { hide } = useAlert();
  const command = useCommand(passportLogin);
  const [busy, run] = useBusy();
  const click = () => {
    if (!configured) return;
    hide();
    void run(async () => {
      const done = await command('/accounts/me/passport/visibility', {
        method: 'PUT',
        body: { shown: { [id]: !on } },
        auth,
      });
      if (done) await refresh();
      document.querySelector<HTMLButtonElement>(`#toggles [data-element="${id}"]`)?.focus();
    });
  };
  return (
    <li>
      <span>
        {T.elements[id][0]}
        <span class="hint">{T.elements[id][1]}</span>
      </span>{' '}
      <Button
        type="button"
        class="switch"
        data-element={id}
        aria-pressed={on ? 'true' : 'false'}
        aria-label={T.showToHost.replace('{element}', T.elements[id][0])}
        busy={busy}
        disabled={!configured}
        onClick={click}
      >
        {''}
      </Button>
    </li>
  );
}

/** What a host sees (`#toggles`): what is always shown, then each element and its switch (PUT …/visibility). */
export function PassportToggles(part: Part) {
  const T = words();
  const passport = usePassport(state => (part.own ? state.passport : null));
  const shown = new Set(passport?.shown || []);
  return (
    <ul class="toggles" id="toggles">
      {passport && (
        <>
          {(T.always as string[]).map(label => (
            <li class="always" key={label}>
              <span>{label}</span>
              <span class="tag">{T.alwaysShown}</span>
            </li>
          ))}
          {ELEMENTS.map(id => (
            <Toggle key={id} id={id} on={shown.has(id)} {...part} />
          ))}
        </>
      )}
    </ul>
  );
}

const COPY = {
  fr: {
    describe: 'Votre présentation',
    firstName: 'Prénom',
    lastName: "Nom (l'hôte n'en voit que l'initiale)",
    presentation: 'Quelques lignes sur vous',
    presentationHint: '500 caractères au plus.',
    languages: 'Langues parlées',
    languagesHint: 'Séparées par des virgules.',
    city: 'Ville',
    save: 'Enregistrer',
    photo: 'Photo',
    photoLede:
      "Un portrait aide l'hôte à vous accueillir. Elle est redressée, réduite et débarrassée de ses métadonnées (lieu, appareil) ; JPEG, PNG ou WebP de 5 Mo au plus.",
    photoAlt: 'Votre photo',
    photoShow: 'Montrer ma photo aux hôtes',
    photoPick: 'Choisir une photo',
    photoRemove: 'Retirer la photo',
    carnet: 'Tampons',
    carnetLede: 'Un tampon par séjour terminé. Personne ne les déclare : ils viennent de vos séjours.',
    prefs: 'Préférences de voyage',
    prefsLede:
      'Toujours privées. Elles préremplissent vos recherches et vos demandes, sur le site comme dans votre assistant.',
    adults: 'Adultes',
    children: 'Enfants',
    pet: 'Je voyage avec un animal',
    currency: "Devise d'affichage",
    eachOwn: 'Celle de chaque logement',
  },
  en: {
    describe: 'About you',
    firstName: 'First name',
    lastName: 'Last name (the host sees its initial only)',
    presentation: 'A few lines about you',
    presentationHint: '500 characters at most.',
    languages: 'Languages spoken',
    languagesHint: 'Separated by commas.',
    city: 'City',
    save: 'Save',
    photo: 'Photo',
    photoLede:
      'A portrait helps the host welcome you. It is turned upright, made smaller and stripped of its metadata (place, device); a JPEG, PNG or WebP of 5 MB at most.',
    photoAlt: 'Your photo',
    photoShow: 'Show my photo to hosts',
    photoPick: 'Choose a photo',
    photoRemove: 'Remove the photo',
    carnet: 'Stamps',
    carnetLede: 'One stamp per completed stay. Nobody declares them: they come from your stays.',
    prefs: 'Travel preferences',
    prefsLede: 'Always private. They prefill your searches and your requests, on the site and in your assistant.',
    adults: 'Adults',
    children: 'Children',
    pet: 'I travel with a pet',
    currency: 'Display currency',
    eachOwn: "Each place's own",
  },
};

/** The traveller's description (PUT /accounts/me/passport): their name, a few lines, the languages they speak, their city. */
export function PassportDescribe({ auth, refresh, configured, own }: Part) {
  const T = words();
  const copy = COPY[lang()];
  const passport = usePassport(state => (own ? state.passport : null));
  const { show, hide } = useAlert();
  const command = useCommand(passportLogin);
  const [busy, run] = useBusy();
  const form = useRef<HTMLFormElement>(null);
  const f = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement;
  useEffect(() => {
    if (!passport || !form.current) return;
    f('firstName').value = passport.firstName ?? '';
    f('lastName').value = passport.lastName ?? '';
    f('presentation').value = passport.presentation ?? '';
    f('languages').value = passport.languages.join(', ');
    f('city').value = passport.city ?? '';
  }, [passport]);
  const submit = (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    void run(async () => {
      const done = await command('/accounts/me/passport', {
        method: 'PUT',
        auth,
        body: {
          firstName: f('firstName').value,
          lastName: f('lastName').value,
          presentation: f('presentation').value,
          languages: f('languages')
            .value.split(',')
            .map(each => each.trim())
            .filter(Boolean),
          city: f('city').value,
        },
      });
      if (done) {
        await refresh();
        show('ok', T.saved);
      }
    });
  };
  return (
    <section class="auth-card" aria-labelledby="desc-title">
      <h2 id="desc-title">{copy.describe}</h2>
      <form id="form-describe" ref={form} onSubmit={submit}>
        <div class="row">
          <div class="field">
            <label for="firstName">{copy.firstName}</label>
            <input id="firstName" name="firstName" type="text" autocomplete="given-name" disabled={!configured} />
          </div>
          <div class="field">
            <label for="lastName">{copy.lastName}</label>
            <input id="lastName" name="lastName" type="text" autocomplete="family-name" disabled={!configured} />
          </div>
        </div>
        <div class="field">
          <label for="presentation">{copy.presentation}</label>
          <textarea
            id="presentation"
            name="presentation"
            rows={3}
            aria-describedby="presentation-hint"
            disabled={!configured}
          />
          <span class="hint" id="presentation-hint">
            {copy.presentationHint}
          </span>
        </div>
        <div class="row">
          <div class="field">
            <label for="languages">{copy.languages}</label>
            <input
              id="languages"
              name="languages"
              type="text"
              aria-describedby="languages-hint"
              disabled={!configured}
            />
            <span class="hint" id="languages-hint">
              {copy.languagesHint}
            </span>
          </div>
          <div class="field">
            <label for="city">{copy.city}</label>
            <input id="city" name="city" type="text" autocomplete="address-level2" disabled={!configured} />
          </div>
        </div>
        <Button class="pill-btn primary" id="describe-save" type="submit" busy={busy} disabled={!configured}>
          {copy.save}
        </Button>
      </form>
    </section>
  );
}

/** The traveller's own photo, always shown to them with whether hosts see it (PUT …/photo, the bytes; POST …/photo/remove). */
export function PassportPhoto({ auth, refresh, configured, own }: Part) {
  const T = words();
  const copy = COPY[lang()];
  const passport = usePassport(state => (own ? state.passport : null));
  const photoUrl = usePassport(state => (own ? state.photoUrl : null));
  const { show, hide } = useAlert();
  const command = useCommand(passportLogin);
  const [showing, runShow] = useBusy();
  const [picking, runPick] = useBusy();
  const [removing, runRemove] = useBusy();
  const file = useRef<HTMLInputElement>(null);
  const shownToHosts = Boolean(passport?.shown?.includes('photo'));

  const showToHosts = () => {
    hide();
    void runShow(async () => {
      const done = await command('/accounts/me/passport/visibility', {
        method: 'PUT',
        body: { shown: { photo: true } },
        auth,
      });
      if (done) await refresh();
    });
  };
  const send = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const chosen = input.files && input.files[0];
    if (!chosen || !configured) return;
    hide();
    void runPick(async () => {
      const done = await command('/accounts/me/passport/photo', { method: 'PUT', auth, raw: chosen });
      forget();
      input.value = '';
      if (done) {
        await refresh();
        const now = usePassport.getState().passport;
        show('ok', now?.shown?.includes('photo') ? T.photoSaved : T.photoSavedHidden);
      }
    });
  };
  const remove = () => {
    hide();
    void runRemove(async () => {
      const done = await command('/accounts/me/passport/photo/remove', { auth });
      forget();
      if (done) {
        await refresh();
        show('ok', T.photoRemoved);
      }
    });
  };
  return (
    <section class="auth-card" aria-labelledby="photo-title">
      <h2 id="photo-title">{copy.photo}</h2>
      <p class="lede">{copy.photoLede}</p>
      <div class="photo-own" id="photo-own" hidden={!photoUrl}>
        <img class="face" id="photo-preview" alt={copy.photoAlt} src={photoUrl ?? undefined} />
        <div>
          <p class="photo-state" id="photo-state" aria-live="polite">
            {photoUrl ? (shownToHosts ? T.photoShownState : T.photoHiddenState) : ''}
          </p>
          <Button
            class="pill-btn"
            id="photo-show"
            type="button"
            hidden={!photoUrl || shownToHosts}
            busy={showing}
            onClick={showToHosts}
          >
            {copy.photoShow}
          </Button>
        </div>
      </div>
      <div class="actions">
        <input
          id="photo-file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          ref={file}
          onChange={send}
          disabled={!configured}
        />
        <Button
          class="pill-btn"
          id="photo-pick"
          type="button"
          busy={picking}
          disabled={!configured}
          onClick={() => file.current?.click()}
        >
          {copy.photoPick}
        </Button>
        <Button
          class="pill-btn"
          id="photo-remove"
          type="button"
          hidden={!passport?.photo}
          busy={removing}
          disabled={!configured}
          onClick={remove}
        >
          {copy.photoRemove}
        </Button>
      </div>
    </section>
  );
}

/** The stamps of the completed stays, with their country, and the welcome stamp; a word when there is no stay yet. */
export function PassportCarnet({ own }: { own: boolean }) {
  const T = words();
  const copy = COPY[lang()];
  const passport = usePassport(state => (own ? state.passport : null));
  return (
    <section class="auth-card" aria-labelledby="carnet-title">
      <h2 id="carnet-title">{copy.carnet}</h2>
      <p class="lede">{copy.carnetLede}</p>
      <div id="carnet">
        {passport && (passport.stamps.length > 0 || passport.welcome) && (
          <StampList
            stamps={passport.stamps}
            withCountry
            welcome={passport.welcome}
            accountId={passport.accountId}
            locale={T.locale}
            {...siteStamps()}
          />
        )}
        {passport && !passport.stamps.length && <p class="muted">{T.noStamps}</p>}
      </div>
    </section>
  );
}

type Setting = { name: string; label: string };

/** The travel preferences (PUT …/preferences), never shown: the party, a pet, the settings looked for, the currency shown. */
export function PassportPreferences({
  auth,
  refresh,
  configured,
  own,
  settings,
}: Part & { settings: Setting[] | null }) {
  const T = words();
  const copy = COPY[lang()];
  const passport = usePassport(state => (own ? state.passport : null));
  const { show, hide } = useAlert();
  const command = useCommand(passportLogin);
  const [busy, run] = useBusy();
  const form = useRef<HTMLFormElement>(null);
  const g = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement;
  useEffect(() => {
    if (!passport || !form.current) return;
    const prefs = passport.preferences || { adults: 1, children: 0, pet: false, settings: [], currency: null };
    g('adults').value = String(prefs.adults);
    g('children').value = String(prefs.children);
    g('pet').checked = prefs.pet;
    (form.current.elements.namedItem('currency') as HTMLSelectElement).value = prefs.currency || '';
    form.current
      .querySelectorAll<HTMLInputElement>('#settings input')
      .forEach(box => (box.checked = prefs.settings.includes(box.value)));
  }, [passport, settings]);
  const submit = (e: Event) => {
    e.preventDefault();
    if (!configured) return;
    hide();
    void run(async () => {
      const done = await command('/accounts/me/passport/preferences', {
        method: 'PUT',
        auth,
        body: {
          adults: Number(g('adults').value),
          children: Number(g('children').value),
          pet: g('pet').checked,
          settings: [...document.querySelectorAll<HTMLInputElement>('#settings input:checked')].map(box => box.value),
          currency: (form.current?.elements.namedItem('currency') as HTMLSelectElement).value || null,
        },
      });
      if (done) {
        await refresh();
        show('ok', T.saved);
      }
    });
  };
  return (
    <section class="auth-card" aria-labelledby="prefs-title">
      <h2 id="prefs-title">{copy.prefs}</h2>
      <p class="lede">{copy.prefsLede}</p>
      <form id="form-preferences" ref={form} onSubmit={submit}>
        <div class="row">
          <div class="field">
            <label for="adults">{copy.adults}</label>
            <input id="adults" name="adults" type="number" min="1" max="16" step="1" disabled={!configured} />
          </div>
          <div class="field">
            <label for="children">{copy.children}</label>
            <input id="children" name="children" type="number" min="0" max="16" step="1" disabled={!configured} />
          </div>
        </div>
        <label class="check">
          <input type="checkbox" name="pet" disabled={!configured} />
          {copy.pet}
        </label>
        <fieldset class="chips" id="settings">
          {settings && (
            <>
              <legend>{T.lookingFor}</legend>
              {settings.map(s => (
                <label class="chip" key={s.name}>
                  <input type="checkbox" name="settings" value={s.name} />
                  {s.label}
                </label>
              ))}
            </>
          )}
        </fieldset>
        <div class="field" style="max-width:280px">
          <label for="currency">{copy.currency}</label>
          <select id="currency" name="currency" disabled={!configured}>
            <option value="">{copy.eachOwn}</option>
            {['EUR', 'CHF', 'GBP', 'JPY'].map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <Button class="pill-btn primary" id="preferences-save" type="submit" busy={busy} disabled={!configured}>
          {copy.save}
        </Button>
      </form>
    </section>
  );
}
