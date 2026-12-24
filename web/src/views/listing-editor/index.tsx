import { useEffect } from 'preact/hooks';

import { answerKey } from '@web/view/answerKey';
import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { HotelField } from '@web/components/molecules/HotelField';
import { ListingTitleRow } from '@web/components/molecules/ListingTitleRow';
import { AreaField, CheckLabel, ChoiceField, ToolForm } from '@web/components/molecules/ToolForm';

/**
 * Akoste's listing editor, an MCP Apps view (ADR 135, ADR 232) that acts: what edit_listing answers of a listing of the host's, in
 * four forms — its description and price, the length of a stay, the house rules, the amenities — each saved by its own tool through
 * the host on the host's gesture (describe_listing, set_stay_limits, declare_house_rules, declare_amenities): the same caller,
 * scopes and rules as the model's call, none that runs on an approval. The form checks a value's shape only (a field required, a
 * number); which values are allowed is the listing's to refuse, by name, and the view shows the refusal beside the form. Publishing
 * is never done here: it is the person's request in the conversation, approved on Akoste's page (ADR 100).
 */

// The amenities of Akoste's fixed list, in its order; apps.spec holds it equal to the shared kernel's.
const AMENITIES = [
  'wifi',
  'kitchen',
  'parking',
  'washer',
  'air-conditioning',
  'heating',
  'pool',
  'garden',
  'workspace',
];
const POLICIES = ['flexible', 'moderate', 'strict'];

interface Words extends ViewTexts {
  title: string;
  status: Record<string, string>;
  describe: string;
  fields: {
    title: string;
    city: string;
    description: string;
    capacity: string;
    bedrooms: string;
    beds: string;
    bathrooms: string;
    nightlyPrice: (currency: string) => string;
    cleaningFee: (currency: string) => string;
    cancellationPolicy: string;
    minNights: string;
    maxNights: string;
    checkInFrom: string;
    checkOutBefore: string;
  };
  policy: Record<string, string>;
  stay: string;
  rules: string;
  pets: string;
  smoking: string;
  events: string;
  amenities: string;
  amenity: Record<string, string>;
  save: string;
  saving: string;
  saved: (section: string) => string;
  otherLanguage: (lang: string) => string;
  readDefault: string;
  publish: string;
  publishNote: string;
  ask: (title: string) => string;
  asked: string;
  notAsked: string;
}

interface HouseRules {
  pets?: boolean;
  smoking?: boolean;
  events?: boolean;
  checkInFrom?: string;
  checkOutBefore?: string;
}

interface Listing {
  id: string;
  title: string;
  status?: string;
  description?: string;
  language?: string;
  defaultLanguage?: string;
  city?: string;
  capacity?: number;
  bedrooms?: number | null;
  beds?: number | null;
  bathrooms?: number | null;
  nightlyPrice?: number;
  cleaningFee?: number;
  currency?: string;
  cancellationPolicy?: string;
  minNights?: number;
  maxNights?: number;
  houseRules?: HouseRules;
  amenities?: string[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement de l’annonce…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Annonce actualisée.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé',
    failed: 'L’opération n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: 'Modifier l’annonce',
    status: { draft: 'Brouillon', published: 'Publiée', suspended: 'Suspendue', archived: 'Archivée' },
    describe: 'Description et prix',
    fields: {
      title: 'Titre',
      city: 'Ville',
      description: 'Description',
      capacity: 'Voyageurs',
      bedrooms: 'Chambres',
      beds: 'Lits',
      bathrooms: 'Salles de bain',
      nightlyPrice: currency => `Prix par nuit (${currency})`,
      cleaningFee: currency => `Ménage (${currency})`,
      cancellationPolicy: 'Annulation',
      minNights: 'Nuits au minimum',
      maxNights: 'Nuits au maximum',
      checkInFrom: 'Arrivée à partir de',
      checkOutBefore: 'Départ avant',
    },
    policy: { flexible: 'Flexible', moderate: 'Modérée', strict: 'Stricte' },
    stay: 'Durée du séjour',
    rules: 'Règlement intérieur',
    pets: 'Animaux acceptés',
    smoking: 'Fumeurs acceptés',
    events: 'Fêtes autorisées',
    amenities: 'Équipements',
    amenity: {
      wifi: 'Wi-Fi',
      kitchen: 'Cuisine',
      parking: 'Parking',
      washer: 'Lave-linge',
      'air-conditioning': 'Climatisation',
      heating: 'Chauffage',
      pool: 'Piscine',
      garden: 'Jardin',
      workspace: 'Espace de travail',
    },
    save: 'Enregistrer',
    saving: 'Enregistrement…',
    saved: section => `${section} : enregistré.`,
    otherLanguage: lang =>
      `La description est montrée en ${lang}, une traduction : elle se modifie dans la langue de l’annonce.`,
    readDefault: 'Lire dans la langue de l’annonce',
    publish: 'Demander la publication',
    publishNote: 'Publier se confirme sur la page d’approbation d’Akoste, après l’aperçu.',
    ask: title => `Je veux publier mon annonce « ${title} ».`,
    asked: 'Demande envoyée dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
  },
  en: {
    loading: 'Loading the listing…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Listing refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused',
    failed: 'The operation did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: 'Edit the listing',
    status: { draft: 'Draft', published: 'Published', suspended: 'Suspended', archived: 'Archived' },
    describe: 'Description and price',
    fields: {
      title: 'Title',
      city: 'City',
      description: 'Description',
      capacity: 'Guests',
      bedrooms: 'Bedrooms',
      beds: 'Beds',
      bathrooms: 'Bathrooms',
      nightlyPrice: currency => `Price a night (${currency})`,
      cleaningFee: currency => `Cleaning (${currency})`,
      cancellationPolicy: 'Cancellation',
      minNights: 'Fewest nights',
      maxNights: 'Most nights',
      checkInFrom: 'Check-in from',
      checkOutBefore: 'Check-out before',
    },
    policy: { flexible: 'Flexible', moderate: 'Moderate', strict: 'Strict' },
    stay: 'Length of stay',
    rules: 'House rules',
    pets: 'Pets allowed',
    smoking: 'Smoking allowed',
    events: 'Events allowed',
    amenities: 'Amenities',
    amenity: {
      wifi: 'Wi-Fi',
      kitchen: 'Kitchen',
      parking: 'Parking',
      washer: 'Washer',
      'air-conditioning': 'Air conditioning',
      heating: 'Heating',
      pool: 'Pool',
      garden: 'Garden',
      workspace: 'Workspace',
    },
    save: 'Save',
    saving: 'Saving…',
    saved: section => `${section}: saved.`,
    otherLanguage: lang =>
      `The description is shown in ${lang}, a translation: it is edited in the listing’s language.`,
    readDefault: 'Read it in the listing’s language',
    publish: 'Ask to publish',
    publishNote: 'Publishing is confirmed on Akoste’s approval page, after the preview.',
    ask: title => `I want to publish my listing “${title}”.`,
    asked: 'Request sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the request on.',
  },
};

// ---- The fields of a form, by their names: the browser holds the values. ----
const field = (form: HTMLFormElement, name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
const value = (form: HTMLFormElement, name: string) => field(form, name)!.value;
const number = (form: HTMLFormElement, name: string) => Number(value(form, name));
const checked = (form: HTMLFormElement, name: string) => field(form, name)!.checked;
const set = (form: HTMLFormElement, name: string, to: unknown) => {
  const node = field(form, name);
  if (node && to !== undefined && to !== null) node.value = String(to);
};
const tick = (form: HTMLFormElement, name: string, on: boolean) => {
  const node = field(form, name);
  if (node) node.checked = on;
};

function Editor({ data: listing, kit, refreshed }: ViewProps<Listing, Words>) {
  const { t } = kit;
  const lang = document.documentElement.lang || 'fr';
  const currency = listing.currency || 'EUR';
  let digits = 2;
  try {
    digits = new Intl.NumberFormat(lang, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    // An unknown currency is shown in its minor unit's hundredths.
  }
  const major = (minor: unknown) => (typeof minor === 'number' ? String(minor / 10 ** digits) : '');
  const minor = (text: string) => Math.round(Number(String(text).replace(',', '.')) * 10 ** digits);
  const translated = Boolean(
    listing.language && listing.defaultLanguage && listing.language !== listing.defaultLanguage,
  );
  const languageName = (code: string) => {
    try {
      return new Intl.DisplayNames([lang], { type: 'language' }).of(code) || code;
    } catch {
      return code;
    }
  };

  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
  }, []);

  const save = (name: string, args: Record<string, unknown>) =>
    kit.command<Listing>(name, { listingId: listing.id, ...args });
  const common = {
    from: listing,
    refusedText: (refusal: { error: string; message?: string }) =>
      `${t.refused}${t.colon}${refusal.error}. ${refusal.message || ''}`,
    saveLabel: t.save,
    savingLabel: t.saving,
    onRefused: (text: string) => kit.status(text),
  };
  const input = (name: keyof Words['fields'], label: string, attributes: Record<string, unknown>, wide = false) => (
    <HotelField id={`f-${name}`} name={name} label={label} wide={wide} {...attributes} />
  );

  const policies = [...new Set([...POLICIES, listing.cancellationPolicy].filter(Boolean) as string[])];
  // The fixed list, and any the listing has beside it: shown as it is, and refused by name if saved.
  const declared = Array.isArray(listing.amenities) ? listing.amenities : [];
  const names = [...AMENITIES, ...declared.filter(name => !AMENITIES.includes(name))];

  return (
    <>
      <h1>{t.title}</h1>
      <ListingTitleRow
        title={listing.title}
        status={listing.status}
        statusLabel={listing.status ? t.status[listing.status] : undefined}
      />
      <ToolForm<Listing>
        {...common}
        name="describe_listing"
        legend={t.describe}
        savedText={t.saved(t.describe)}
        save={form => {
          const args: Record<string, unknown> = {
            title: value(form, 'title'),
            city: value(form, 'city'),
            capacity: number(form, 'capacity'),
            nightlyPrice: minor(value(form, 'nightlyPrice')),
            cleaningFee: minor(value(form, 'cleaningFee')),
            cancellationPolicy: value(form, 'cancellationPolicy'),
          };
          // A translation is never written over the listing's own text: the description is left out, and kept.
          if (!translated) args.description = value(form, 'description');
          for (const count of ['bedrooms', 'beds', 'bathrooms'])
            if (value(form, count) !== '') args[count] = number(form, count);
          return save('describe_listing', args);
        }}
        fill={(form, from) => {
          for (const name of ['title', 'city', 'cancellationPolicy', 'capacity', 'bedrooms', 'beds', 'bathrooms'])
            set(form, name, from[name as keyof Listing]);
          if (!translated) set(form, 'description', from.description);
          set(form, 'nightlyPrice', major(from.nightlyPrice));
          set(form, 'cleaningFee', major(from.cleaningFee));
        }}
      >
        <div class="fields">
          {input('title', t.fields.title, { type: 'text', required: true }, true)}
          {input('city', t.fields.city, { type: 'text', required: true })}
          <ChoiceField
            id="f-cancellationPolicy"
            name="cancellationPolicy"
            label={t.fields.cancellationPolicy}
            options={policies.map(policy => [policy, t.policy[policy] || policy])}
          />
          {translated ? (
            <div class="field wide">
              <p class="notice warn" role="status">
                {t.otherLanguage(languageName(listing.language!))}
              </p>
              <button
                type="button"
                data-action="read-default"
                onClick={() => void kit.read({ listingId: listing.id, language: listing.defaultLanguage })}
              >
                {t.readDefault}
              </button>
            </div>
          ) : (
            <AreaField id="f-description" name="description" label={t.fields.description} wide />
          )}
          {input('capacity', t.fields.capacity, { type: 'number', required: true })}
          {input('bedrooms', t.fields.bedrooms, { type: 'number' })}
          {input('beds', t.fields.beds, { type: 'number' })}
          {input('bathrooms', t.fields.bathrooms, { type: 'number' })}
          {input('nightlyPrice', t.fields.nightlyPrice(currency), { type: 'number', step: 'any', required: true })}
          {input('cleaningFee', t.fields.cleaningFee(currency), { type: 'number', step: 'any', required: true })}
        </div>
      </ToolForm>
      <ToolForm<Listing>
        {...common}
        name="set_stay_limits"
        legend={t.stay}
        savedText={t.saved(t.stay)}
        save={form =>
          save('set_stay_limits', { minNights: number(form, 'minNights'), maxNights: number(form, 'maxNights') })
        }
        fill={(form, from) => {
          set(form, 'minNights', from.minNights);
          set(form, 'maxNights', from.maxNights);
        }}
      >
        <div class="fields">
          {input('minNights', t.fields.minNights, { type: 'number', required: true })}
          {input('maxNights', t.fields.maxNights, { type: 'number', required: true })}
        </div>
      </ToolForm>
      <ToolForm<Listing>
        {...common}
        name="declare_house_rules"
        legend={t.rules}
        savedText={t.saved(t.rules)}
        save={form =>
          save('declare_house_rules', {
            pets: checked(form, 'pets'),
            smoking: checked(form, 'smoking'),
            events: checked(form, 'events'),
            checkInFrom: value(form, 'checkInFrom'),
            checkOutBefore: value(form, 'checkOutBefore'),
          })
        }
        fill={(form, from) => {
          const answered = from.houseRules || {};
          for (const name of ['pets', 'smoking', 'events'] as const) tick(form, name, Boolean(answered[name]));
          set(form, 'checkInFrom', answered.checkInFrom);
          set(form, 'checkOutBefore', answered.checkOutBefore);
        }}
      >
        <div class="checks">
          <CheckLabel name="pets" label={t.pets} />
          <CheckLabel name="smoking" label={t.smoking} />
          <CheckLabel name="events" label={t.events} />
        </div>
        <div class="fields" style="margin-top: 10px">
          {input('checkInFrom', t.fields.checkInFrom, { type: 'time', required: true })}
          {input('checkOutBefore', t.fields.checkOutBefore, { type: 'time', required: true })}
        </div>
      </ToolForm>
      <ToolForm<Listing>
        {...common}
        name="declare_amenities"
        legend={t.amenities}
        savedText={t.saved(t.amenities)}
        save={form => save('declare_amenities', { amenities: names.filter(name => checked(form, `amenity:${name}`)) })}
        fill={(form, from) => {
          const now = Array.isArray(from.amenities) ? from.amenities : [];
          for (const name of names) tick(form, `amenity:${name}`, now.includes(name));
        }}
      >
        <div class="checks">
          {names.map(name => (
            <CheckLabel key={name} name={`amenity:${name}`} label={t.amenity[name] || name} />
          ))}
        </div>
      </ToolForm>
      {listing.status === 'draft' ? (
        <div>
          <button
            type="button"
            data-action="publish"
            onClick={async () =>
              kit.status((await kit.message(t.ask(listing.title), { listingId: listing.id })) ? t.asked : t.notAsked)
            }
          >
            {t.publish}
          </button>
          <p class="muted">{t.publishNote}</p>
        </div>
      ) : null}
      <Toolbar />
    </>
  );
}

/** Each answer drawn anew, its forms filled from it: what was typed on the last one does not outlive it. */
function ListingEditor(props: ViewProps<Listing, Words>) {
  return <Editor key={answerKey(props.data)} {...props} />;
}

akosteView<Listing, Words>({
  appName: 'akoste-listing-editor',
  tool: 'edit_listing',
  texts: TEXTS,
  argsOf: (listing, input) =>
    listing
      ? { listingId: listing.id, ...(input.language && { language: input.language }) }
      : input.listingId
        ? { ...input }
        : null,
  View: ListingEditor,
});
