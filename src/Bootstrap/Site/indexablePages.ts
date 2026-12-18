import { BRAND_MARK } from '@Bootstrap/OAuth/interactionStyles';

/**
 * The pages search engines and assistants read (ADR 136, the indexable-pages storm): one per listing the search shows, one per
 * establishment the search of room types can show, one per city that has either, and an index of the cities; each in French and in
 * English, pointing at the other, with its structured data (schema.org), and the sitemap that lists them. Rendering only: what is
 * rendered is read from the API's public reads by `writeIndexablePages.ts`, and nothing here reads the network or the disk.
 *
 * A page shows what the public read of the thing shows already, nothing more: never an address nor arrival instructions; a home's
 * point is the one anyone reads (to within 100 metres). A price is a starting price: a stay is priced by a quote, on the site.
 */

export const SITE = 'https://akoste.exostic.com';

export type Language = 'fr' | 'en';
export const LANGUAGES: Language[] = ['fr', 'en'];

/** A listing as `GET /listings/{id}` answers it, in one language: the fields a page shows. */
export interface ListingRead {
  id: string;
  title: string;
  description: string;
  language: string;
  city: string;
  country: string;
  capacity: number;
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  nightlyPrice: number;
  cleaningFee: number;
  currency: string;
  cancellationPolicy: string;
  amenities: string[];
  settings: string[];
  photos: { url: string }[];
  location: { latitude: number; longitude: number; withinMetres: number } | null;
  verified: boolean;
}

/** A rating as the index answers it. */
export interface Rating {
  overall: number;
  count: number;
}

/** An establishment as `GET /establishments/{id}` answers it, in one language, with the room types the index named. */
export interface EstablishmentRead {
  id: string;
  name: string;
  description: string;
  city: string;
  country: string;
  location: { latitude: number; longitude: number } | null;
  roomTypes: {
    id: string;
    name: string;
    description: string;
    capacity: number;
    nightlyPrice: number;
    currency: string;
  }[];
}

/** The words a page needs in one language: its own, and the labels the site's listing page already gives. */
export interface Words {
  amenity: Record<string, string>;
  policy: Record<string, string>;
  setting: Record<string, string>;
}

const TEXT = {
  fr: {
    locale: 'fr-FR',
    guests: (n: number) => `${n} voyageur${n > 1 ? 's' : ''}`,
    bedrooms: (n: number) => `${n} chambre${n > 1 ? 's' : ''}`,
    beds: (n: number) => `${n} lit${n > 1 ? 's' : ''}`,
    bathrooms: (n: number) => `${n} salle${n > 1 ? 's' : ''} de bain`,
    from: (price: string) => `À partir de ${price} la nuit`,
    cleaning: (price: string) => `Ménage\u00A0: ${price}`,
    noCleaning: 'Pas de frais de ménage',
    rated: (overall: number, count: number) => `Noté ${overall} sur 5 (${count} avis)`,
    unrated: 'Pas encore d’avis',
    verified: 'Logement vérifié par Akoste',
    amenities: 'Équipements',
    settings: 'Cadre',
    priceNote:
      'Le prix de la nuit peut varier selon les dates\u202F; le prix complet du séjour (nuits, ménage, taxe de séjour) est donné par un devis. Akoste ne prend aucune commission.',
    book: 'Voir les disponibilités et réserver',
    cityTitle: (city: string) => `Locations à ${city} sans commission — Akoste`,
    cityHeading: (city: string) => `Logements à ${city}`,
    cityIntro: (city: string, n: number) =>
      `${n} logement${n > 1 ? 's' : ''} à louer à ${city} sur Akoste, sans commission ni pour le voyageur ni pour l’hôte. Le prix affiché est celui de l’hôte.`,
    hotels: 'Hôtels',
    rooms: 'Chambres',
    roomOf: (capacity: number) => `jusqu’à ${capacity} voyageur${capacity > 1 ? 's' : ''}`,
    citiesTitle: 'Toutes les villes — Akoste',
    citiesHeading: 'Les villes où louer sur Akoste',
    other: 'English',
    listingTitle: (title: string, city: string) => `${title} à ${city} — Akoste`,
    establishmentTitle: (name: string, city: string) => `${name}, hôtel à ${city} — Akoste`,
  },
  en: {
    locale: 'en-GB',
    guests: (n: number) => `${n} guest${n > 1 ? 's' : ''}`,
    bedrooms: (n: number) => `${n} bedroom${n > 1 ? 's' : ''}`,
    beds: (n: number) => `${n} bed${n > 1 ? 's' : ''}`,
    bathrooms: (n: number) => `${n} bathroom${n > 1 ? 's' : ''}`,
    from: (price: string) => `From ${price} a night`,
    cleaning: (price: string) => `Cleaning: ${price}`,
    noCleaning: 'No cleaning fee',
    rated: (overall: number, count: number) => `Rated ${overall} out of 5 (${count} reviews)`,
    unrated: 'No reviews yet',
    verified: 'Home verified by Akoste',
    amenities: 'Amenities',
    settings: 'Setting',
    priceNote:
      'The nightly price may vary with the dates; the full price of a stay (nights, cleaning, tourist tax) is given by a quote. Akoste takes no commission.',
    book: 'See availability and book',
    cityTitle: (city: string) => `Commission-free rentals in ${city} — Akoste`,
    cityHeading: (city: string) => `Homes in ${city}`,
    cityIntro: (city: string, n: number) =>
      `${n} home${n > 1 ? 's' : ''} to rent in ${city} on Akoste, with no commission for the traveller nor the host. The price shown is the host's.`,
    hotels: 'Hotels',
    rooms: 'Rooms',
    roomOf: (capacity: number) => `up to ${capacity} guest${capacity > 1 ? 's' : ''}`,
    citiesTitle: 'Every city — Akoste',
    citiesHeading: 'The cities to rent in on Akoste',
    other: 'Français',
    listingTitle: (title: string, city: string) => `${title} in ${city} — Akoste`,
    establishmentTitle: (name: string, city: string) => `${name}, hotel in ${city} — Akoste`,
  },
} as const;

/** A city's part of a path: lower case, accents and punctuation dropped, words joined by hyphens (`Saint-Étienne` → `saint-etienne`). */
export function slugOf(city: string): string {
  return (
    city
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'city'
  );
}

/** The path of a page, from the site's root, with its trailing slash. */
export const paths = {
  listing: (language: Language, id: string) =>
    language === 'fr' ? `/logements/${encodeURIComponent(id)}/` : `/en/homes/${encodeURIComponent(id)}/`,
  establishment: (language: Language, id: string) =>
    language === 'fr' ? `/etablissements/${encodeURIComponent(id)}/` : `/en/establishments/${encodeURIComponent(id)}/`,
  city: (language: Language, city: string) =>
    language === 'fr' ? `/villes/${slugOf(city)}/` : `/en/cities/${slugOf(city)}/`,
  cities: (language: Language) => (language === 'fr' ? '/villes/' : '/en/cities/'),
  book: (language: Language, id: string) => `${language === 'fr' ? '' : '/en'}/listing/#${encodeURIComponent(id)}`,
  room: (language: Language, establishmentId: string, typeId: string) =>
    `${language === 'fr' ? '' : '/en'}/room/#${encodeURIComponent(establishmentId)}/${encodeURIComponent(typeId)}`,
};

/** The other language of a page. */
const other = (language: Language): Language => (language === 'fr' ? 'en' : 'fr');

export function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Structured data inside a script element: `<` is escaped so that no text can close the element. */
function jsonLd(data: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** An amount in minor units, in the page's language: `95 €`, `€95`. */
export function money(amount: number, currency: string, language: Language): string {
  return new Intl.NumberFormat(TEXT[language].locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);
}

/** The relative way from a page's directory back to the site's root, so that the page works wherever the site is served. */
function rootOf(path: string): string {
  return '../'.repeat(path.split('/').filter(Boolean).length);
}

interface Page {
  language: Language;
  path: string;
  alternate: string;
  title: string;
  description: string;
  body: string;
  data: unknown;
  image?: string;
}

/**
 * The Content-Security-Policy of an indexable page, as a <meta> (the site is static files: no header of ours). The page runs the
 * site's own navigation script and nothing inline (its JSON-LD is data, not run), and reaches nothing: its styles, fonts and icons are the site's, its photos any https
 * address. The site's own pages carry theirs, written by csp/csp.mjs.
 */
export const INDEXABLE_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/** A whole page: its head (title, description, canonical, its other language, the manifest), the site's bar, its body. */
function page({ language, path, alternate, title, description, body, data, image }: Page): string {
  const root = rootOf(path);
  const [fr, en] = language === 'fr' ? [path, alternate] : [alternate, path];
  const t = TEXT[language];
  return `<!doctype html>
<html lang="${language}">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${INDEXABLE_POLICY}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escape(title)}</title>
    <meta name="description" content="${escape(description)}" />
    <link rel="canonical" href="${SITE}${path}" />
    <link rel="alternate" hreflang="fr" href="${SITE}${fr}" />
    <link rel="alternate" hreflang="en" href="${SITE}${en}" />
    <link rel="alternate" hreflang="x-default" href="${SITE}${en}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${escape(title)}" />
    <meta property="og:description" content="${escape(description)}" />
    <meta property="og:url" content="${SITE}${path}" />
    <meta property="og:image" content="${escape(image ?? `${SITE}/og.png`)}" />
    <meta name="theme-color" content="#1b4a61" />
    <link rel="icon" href="${root}favicon.svg" type="image/svg+xml" />
    <link rel="manifest" href="${root}manifest.webmanifest" />
    <link rel="apple-touch-icon" href="${root}brand/akoste-icon-256.png" />
    <link rel="stylesheet" href="${root}fonts/fonts.css" />
    <link rel="stylesheet" href="${root}home.css" />
    <link rel="stylesheet" href="${root}account.css" />
    <link rel="stylesheet" href="${root}nav.css" />
    ${jsonLd(data)}
  </head>
  <body data-page="indexable">
    <header class="bar">
      <div class="wrap">
        <a class="brand" href="${root}${language === 'fr' ? '' : 'en/'}" aria-label="Akoste">${BRAND_MARK}</a>
        <a class="small" href="${root}${alternate.replace(/^\//, '')}" hreflang="${other(language)}">${t.other}</a>
      </div>
    </header>
    <main class="wrap">
${body}
    </main>
  </body>
</html>
`;
}

function facts(listing: ListingRead, language: Language): string[] {
  const t = TEXT[language];
  return [
    t.guests(listing.capacity),
    listing.bedrooms === null ? null : t.bedrooms(listing.bedrooms),
    listing.beds === null ? null : t.beds(listing.beds),
    listing.bathrooms === null ? null : t.bathrooms(listing.bathrooms),
  ].filter((each): each is string => each !== null);
}

/** The page of a listing, in one language; `alternate` is the listing read in the other. */
export function listingPage(listing: ListingRead, rating: Rating | null, words: Words, language: Language): string {
  const t = TEXT[language];
  const path = paths.listing(language, listing.id);
  const from = money(listing.nightlyPrice, listing.currency, language);
  const amenities = listing.amenities.map(name => words.amenity[name] ?? name);
  const settings = listing.settings.map(name => words.setting[name] ?? name);
  const description = `${listing.title} — ${listing.city}. ${facts(listing, language).join(', ')}. ${t.from(from)}.`;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'VacationRental',
    '@id': `${SITE}${paths.listing('en', listing.id)}#listing`,
    identifier: listing.id,
    name: listing.title,
    description: listing.description || undefined,
    url: `${SITE}${path}`,
    inLanguage: language,
    image: listing.photos.map(photo => photo.url),
    address: { '@type': 'PostalAddress', addressLocality: listing.city, addressCountry: listing.country },
    ...(listing.location
      ? {
          geo: {
            '@type': 'GeoCoordinates',
            latitude: listing.location.latitude,
            longitude: listing.location.longitude,
          },
        }
      : {}),
    containsPlace: {
      '@type': 'Accommodation',
      occupancy: { '@type': 'QuantitativeValue', maxValue: listing.capacity },
      ...(listing.bedrooms === null ? {} : { numberOfBedrooms: listing.bedrooms }),
      ...(listing.bathrooms === null ? {} : { numberOfBathroomsTotal: listing.bathrooms }),
      ...(listing.beds === null ? {} : { bed: { '@type': 'BedDetails', numberOfBeds: listing.beds } }),
      amenityFeature: listing.amenities.map(name => ({
        '@type': 'LocationFeatureSpecification',
        name: words.amenity[name] ?? name,
        value: true,
      })),
    },
    ...(rating
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: rating.overall,
            reviewCount: rating.count,
            bestRating: 5,
          },
        }
      : {}),
    makesOffer: {
      '@type': 'Offer',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: listing.nightlyPrice / 100,
        priceCurrency: listing.currency,
        unitCode: 'DAY',
        referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitText: language === 'fr' ? 'nuit' : 'night' },
      },
      url: `${SITE}${paths.book(language, listing.id)}`,
    },
  };
  const list = (items: string[]) =>
    `<ul class="chips-list">${items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>`;
  const body = `      <article class="indexable">
        <h1>${escape(listing.title)}</h1>
        <p><a href="${rootOf(path)}${paths.city(language, listing.city).replace(/^\//, '')}">${escape(listing.city)}</a> · ${escape(facts(listing, language).join(' · '))}</p>
${listing.photos
  .slice(0, 6)
  .map(photo => `        <img src="${escape(photo.url)}" alt="${escape(listing.title)}" loading="lazy" width="640" />`)
  .join('\n')}
        <p><strong>${escape(t.from(from))}</strong> · ${escape(listing.cleaningFee > 0 ? t.cleaning(money(listing.cleaningFee, listing.currency, language)) : t.noCleaning)} · ${escape(words.policy[listing.cancellationPolicy] ?? listing.cancellationPolicy)}</p>
        <p>${escape(rating ? t.rated(rating.overall, rating.count) : t.unrated)}${listing.verified ? ` · ${escape(t.verified)}` : ''}</p>
${
  listing.description
    ? listing.description
        .split(/\n{2,}/)
        .map(paragraph => `        <p>${escape(paragraph)}</p>`)
        .join('\n')
    : ''
}
${amenities.length ? `        <h2>${t.amenities}</h2>\n        ${list(amenities)}` : ''}
${settings.length ? `        <h2>${t.settings}</h2>\n        ${list(settings)}` : ''}
        <p class="muted small">${escape(t.priceNote)}</p>
        <p><a class="btn" href="${rootOf(path)}${paths.book(language, listing.id).replace(/^\//, '')}">${escape(t.book)}</a></p>
      </article>`;
  return page({
    language,
    path,
    alternate: paths.listing(other(language), listing.id),
    title: t.listingTitle(listing.title, listing.city),
    description,
    body,
    data,
    image: listing.photos[0]?.url,
  });
}

/** The page of an establishment, in one language, with its room types the index named. */
export function establishmentPage(establishment: EstablishmentRead, language: Language): string {
  const t = TEXT[language];
  const path = paths.establishment(language, establishment.id);
  const lowest = [...establishment.roomTypes].sort((a, b) => a.nightlyPrice - b.nightlyPrice)[0];
  const description = `${establishment.name} — ${establishment.city}.${lowest ? ` ${t.from(money(lowest.nightlyPrice, lowest.currency, language))}.` : ''}`;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Hotel',
    '@id': `${SITE}${paths.establishment('en', establishment.id)}#establishment`,
    identifier: establishment.id,
    name: establishment.name,
    description: establishment.description || undefined,
    url: `${SITE}${path}`,
    inLanguage: language,
    address: { '@type': 'PostalAddress', addressLocality: establishment.city, addressCountry: establishment.country },
    ...(establishment.location
      ? {
          geo: {
            '@type': 'GeoCoordinates',
            latitude: establishment.location.latitude,
            longitude: establishment.location.longitude,
          },
        }
      : {}),
    containsPlace: establishment.roomTypes.map(type => ({
      '@type': 'HotelRoom',
      name: type.name,
      description: type.description || undefined,
      occupancy: { '@type': 'QuantitativeValue', maxValue: type.capacity },
    })),
    makesOffer: establishment.roomTypes.map(type => ({
      '@type': 'Offer',
      name: type.name,
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: type.nightlyPrice / 100,
        priceCurrency: type.currency,
        unitCode: 'DAY',
      },
      url: `${SITE}${paths.room(language, establishment.id, type.id)}`,
    })),
  };
  const root = rootOf(path);
  const body = `      <article class="indexable">
        <h1>${escape(establishment.name)}</h1>
        <p><a href="${root}${paths.city(language, establishment.city).replace(/^\//, '')}">${escape(establishment.city)}</a></p>
${establishment.description ? `        <p>${escape(establishment.description)}</p>` : ''}
        <h2>${t.rooms}</h2>
        <ul>
${establishment.roomTypes
  .map(
    type =>
      `          <li><a href="${root}${paths.room(language, establishment.id, type.id).replace(/^\//, '')}">${escape(type.name)}</a> — ${escape(t.roomOf(type.capacity))}, ${escape(t.from(money(type.nightlyPrice, type.currency, language)))}</li>`,
  )
  .join('\n')}
        </ul>
        <p class="muted small">${escape(t.priceNote)}</p>
      </article>`;
  return page({
    language,
    path,
    alternate: paths.establishment(other(language), establishment.id),
    title: t.establishmentTitle(establishment.name, establishment.city),
    description,
    body,
    data,
  });
}

/** What a city's page lists: its listings and its establishments, each with what its card shows. */
export interface CityContents {
  city: string;
  country: string;
  listings: { id: string; title: string; from: string; rating: Rating | null }[];
  establishments: { id: string; name: string }[];
}

/** The page of a city, in one language: its homes and its hotels, each linked to its own page. */
export function cityPage(contents: CityContents, language: Language): string {
  const t = TEXT[language];
  const path = paths.city(language, contents.city);
  const root = rootOf(path);
  const count = contents.listings.length + contents.establishments.length;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: t.cityHeading(contents.city),
    url: `${SITE}${path}`,
    inLanguage: language,
    numberOfItems: count,
    itemListElement: [
      ...contents.listings.map(each => `${SITE}${paths.listing(language, each.id)}`),
      ...contents.establishments.map(each => `${SITE}${paths.establishment(language, each.id)}`),
    ].map((url, index) => ({ '@type': 'ListItem', position: index + 1, url })),
  };
  const body = `      <h1>${escape(t.cityHeading(contents.city))}</h1>
      <p>${escape(t.cityIntro(contents.city, count))}</p>
${
  contents.listings.length
    ? `      <ul>
${contents.listings
  .map(
    each =>
      `        <li><a href="${root}${paths.listing(language, each.id).replace(/^\//, '')}">${escape(each.title)}</a> — ${escape(each.from)}${each.rating ? ` · ${escape(t.rated(each.rating.overall, each.rating.count))}` : ''}</li>`,
  )
  .join('\n')}
      </ul>`
    : ''
}
${
  contents.establishments.length
    ? `      <h2>${t.hotels}</h2>
      <ul>
${contents.establishments
  .map(
    each =>
      `        <li><a href="${root}${paths.establishment(language, each.id).replace(/^\//, '')}">${escape(each.name)}</a></li>`,
  )
  .join('\n')}
      </ul>`
    : ''
}
      <p><a href="${root}${paths.cities(language).replace(/^\//, '')}">${escape(t.citiesHeading)}</a></p>`;
  return page({
    language,
    path,
    alternate: paths.city(other(language), contents.city),
    title: t.cityTitle(contents.city),
    description: t.cityIntro(contents.city, count),
    body,
    data,
  });
}

/** The index of the cities, in one language, each linked to its page. */
export function citiesPage(cities: { city: string; count: number }[], language: Language): string {
  const t = TEXT[language];
  const path = paths.cities(language);
  const root = rootOf(path);
  const body = `      <h1>${escape(t.citiesHeading)}</h1>
      <ul>
${cities
  .map(
    each =>
      `        <li><a href="${root}${paths.city(language, each.city).replace(/^\//, '')}">${escape(each.city)}</a> (${each.count})</li>`,
  )
  .join('\n')}
      </ul>`;
  return page({
    language,
    path,
    alternate: paths.cities(other(language)),
    title: t.citiesTitle,
    description: t.citiesHeading,
    body,
    data: {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: t.citiesHeading,
      url: `${SITE}${path}`,
      itemListElement: cities.map((each, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${SITE}${paths.city(language, each.city)}`,
      })),
    },
  });
}

/** The sitemap of the generated pages: each French path with its English one, both alternates of each other. */
export function sitemap(pairs: { fr: string; en: string }[]): string {
  const url = (loc: string, pair: { fr: string; en: string }) => `  <url>
    <loc>${SITE}${loc}</loc>
    <xhtml:link rel="alternate" hreflang="fr" href="${SITE}${pair.fr}" />
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${pair.en}" />
  </url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pairs.flatMap(pair => [url(pair.fr, pair), url(pair.en, pair)]).join('\n')}
</urlset>
`;
}

/**
 * The navigation every page of the site carries (ADR 178), as nav/nav.mjs writes it into one of the site's own pages: its header
 * and its footer, read from that page at `from` (its path from the site's root, `/listing/`), so that they are written once.
 */
export interface SiteChrome {
  from: string;
  header: string;
  footer: string;
}

/** The header and the footer of a page of the site, written between nav/nav.mjs's markers; throws if the page has none. */
export function siteChrome(html: string, from: string): SiteChrome {
  const header = /<!-- nav:start[^>]*-->\n([\s\S]*?)\n\s*<!-- nav:end -->/.exec(html)?.[1];
  const footer = /<!-- footer:start[^>]*-->\n([\s\S]*?)\n\s*<!-- footer:end -->/.exec(html)?.[1];
  if (!header || !footer) throw new Error(`The site's page ${from} carries no navigation written by nav/nav.mjs`);
  return { from, header, footer };
}

/**
 * An indexable page at `path`, given the site's navigation: its own bar is replaced by the site's header and the site's footer
 * follows its main. Every address of the navigation is read from the page it was written for and written again from this one;
 * the link to the other language goes to this page's other language, and no link says it is the page shown.
 */
export function dressed(html: string, chrome: SiteChrome, path: string): string {
  const own = /<header class="bar">[\s\S]*?<a class="small" href="([^"]*)"[\s\S]*?<\/header>/.exec(html);
  if (!own) throw new Error(`The page ${path} has no bar of its own`);
  const alternate = own[1];
  const otherOfChrome = /id="other-lang" href="([^"]*)"/.exec(chrome.header)?.[1];
  const root = rootOf(path);
  const rebased = (fragment: string) =>
    fragment
      .replace(/ aria-current="page"/g, '')
      .replace(/ data-root="[^"]*"/g, ` data-root="${root}"`)
      .replace(/ (href|src)="([^"]*)"/g, (whole, attribute: string, value: string) => {
        if (value === otherOfChrome) return ` ${attribute}="${alternate}"`;
        if (/^([a-z]+:|#|\/)/i.test(value)) return whole;
        const url = new URL(value, `${SITE}${chrome.from}`);
        return ` ${attribute}="${root}${url.pathname.slice(1)}${url.search}${url.hash}"`;
      });
  return html
    .replace(own[0], () => rebased(chrome.header).trimStart())
    .replace(/<\/main>\n/, () => `</main>\n    ${rebased(chrome.footer).trimStart()}\n`);
}
