import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { MissingPhoto, Photo } from '@web/components/atoms/Photo';

/**
 * A comparison, an MCP Apps view (ADR 135, ADR 171, ADR 232): the two or three accommodations show_comparison answers, side by side,
 * in the order they were asked for: what each offers, its terms, its rating and, with dates, the full price of the stay or the rule
 * that refused it. Presentation only: it ranks nothing and decides nothing; the recommendation is the assistant's, in the
 * conversation. Quoting a listing is the person's request sent in the conversation (ui/message).
 */
interface Words extends ViewTexts {
  refreshed: string;
  photoMissing: string;
  noCover: string;
  coverOf: string;
  title: string;
  stay: (from: string, to: string, guests: string) => string;
  unavailable: string;
  rows: Record<
    'place' | 'capacity' | 'rooms' | 'price' | 'cleaning' | 'total' | 'policy' | 'mode' | 'rating' | 'amenities',
    string
  >;
  guests: (n: number) => string;
  free: string;
  policies: Record<string, string>;
  modes: Record<string, string>;
  noRating: string;
  refusedStay: (name: string) => string;
  quote: string;
  ask: (title: string) => string;
  asked: string;
  notAsked: string;
}

interface Compared {
  id: string;
  title: string;
  refused?: string;
  city?: string | null;
  country?: string | null;
  capacity: number;
  bedrooms?: number | null;
  beds?: number | null;
  bathrooms?: number | null;
  free?: boolean;
  nightlyPrice: number;
  cleaningFee?: number | null;
  currency: string;
  cancellationPolicy: string;
  bookingMode: string;
  rating?: { overall: number; count: number } | null;
  amenities?: string[];
  photos?: { id: string; url: string }[];
  stay?: { total?: number; currency?: string; refused?: string } | null;
}

interface Answer {
  listings: Compared[];
  checkIn?: string;
  checkOut?: string;
  guests?: string;
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Comparaison…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Comparaison actualisée.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette comparaison',
    failed: 'La comparaison n’a pas abouti.',
    cancelled: 'La comparaison a été annulée.',
    colon: ' : ',
    photoMissing: 'Photo indisponible',
    noCover: 'Pas encore de photo',
    coverOf: 'Photo de couverture',
    title: 'Comparaison',
    stay: (from, to, guests) => `Du ${from} au ${to}, ${guests} voyageur${Number(guests) > 1 ? 's' : ''}`,
    unavailable: 'Logement indisponible',
    rows: {
      place: 'Lieu',
      capacity: 'Capacité',
      rooms: 'Chambres · lits · sdb',
      price: 'Prix par nuit',
      cleaning: 'Ménage',
      total: 'Total du séjour',
      policy: 'Annulation',
      mode: 'Réservation',
      rating: 'Note',
      amenities: 'Équipements',
    },
    guests: n => `${n} voyageur${n > 1 ? 's' : ''}`,
    free: 'Accueil gratuit',
    policies: { flexible: 'Flexible', moderate: 'Modérée', strict: 'Stricte' },
    modes: { instant: 'Immédiate', request: 'Sur demande' },
    noRating: 'Pas encore d’avis',
    refusedStay: name => `Non disponible (${name})`,
    quote: 'Demander un devis',
    ask: title => `Fais-moi un devis pour « ${title} » aux dates de la comparaison.`,
    asked: 'Demande envoyée.',
    notAsked: 'La demande n’a pas pu être envoyée dans la conversation.',
  },
  en: {
    loading: 'Comparing…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Comparison refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this comparison',
    failed: 'The comparison did not complete.',
    cancelled: 'The comparison was cancelled.',
    colon: ': ',
    photoMissing: 'Photo unavailable',
    noCover: 'No photo yet',
    coverOf: 'Cover photo',
    title: 'Comparison',
    stay: (from, to, guests) => `${from} to ${to}, ${guests} guest${Number(guests) > 1 ? 's' : ''}`,
    unavailable: 'Accommodation unavailable',
    rows: {
      place: 'Place',
      capacity: 'Capacity',
      rooms: 'Bedrooms · beds · baths',
      price: 'Price a night',
      cleaning: 'Cleaning',
      total: 'Stay total',
      policy: 'Cancellation',
      mode: 'Booking',
      rating: 'Rating',
      amenities: 'Amenities',
    },
    guests: n => `${n} guest${n > 1 ? 's' : ''}`,
    free: 'Hosted for free',
    policies: { flexible: 'Flexible', moderate: 'Moderate', strict: 'Strict' },
    modes: { instant: 'Instant', request: 'On request' },
    noRating: 'No reviews yet',
    refusedStay: name => `Not available (${name})`,
    quote: 'Ask for a quote',
    ask: title => `Quote “${title}” for the dates of the comparison.`,
    asked: 'Request sent.',
    notAsked: 'The request could not be sent in the conversation.',
  },
};

const dash = '—';

/** A listing's cover, in its column's head: the photo, or the words that say it has none or that it cannot be loaded. */
function Cover({ listing, t }: { listing: Compared; t: Words }) {
  const photo = Array.isArray(listing.photos) ? listing.photos[0] : null;
  if (!photo) return <MissingPhoto label={t.noCover} text={t.noCover} />;
  return (
    <Photo
      src={photo.url}
      alt={`${t.coverOf} – ${listing.title}`}
      loading="eager"
      missing={{ label: t.photoMissing, text: t.photoMissing }}
    />
  );
}

function Comparison({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t, money, score } = kit;
  const listings = Array.isArray(answer.listings) ? answer.listings : [];
  const known = listings.filter(listing => !listing.refused);
  const rows = (
    [
      [t.rows.place, l => [l.city, l.country].filter(Boolean).join(', ')],
      [t.rows.capacity, l => t.guests(Number(l.capacity))],
      [
        t.rows.rooms,
        l => [l.bedrooms, l.beds, l.bathrooms].map(n => (n === null || n === undefined ? dash : String(n))).join(' · '),
      ],
      [t.rows.price, l => (l.free ? t.free : money(Number(l.nightlyPrice), l.currency))],
      [t.rows.cleaning, l => (l.free ? dash : money(Number(l.cleaningFee || 0), l.currency))],
      answer.checkIn
        ? [
            t.rows.total,
            l =>
              !l.stay ? (
                dash
              ) : l.stay.refused ? (
                t.refusedStay(l.stay.refused)
              ) : (
                <span class="total">{money(Number(l.stay.total), l.stay.currency)}</span>
              ),
          ]
        : null,
      [t.rows.policy, l => t.policies[l.cancellationPolicy] || l.cancellationPolicy],
      [t.rows.mode, l => t.modes[l.bookingMode] || l.bookingMode],
      [
        t.rows.rating,
        l => (l.rating && l.rating.count ? `★ ${score(l.rating.overall)} (${l.rating.count})` : t.noRating),
      ],
      [t.rows.amenities, l => (Array.isArray(l.amenities) && l.amenities.length ? l.amenities.join(', ') : dash)],
    ] as ([string, (l: Compared) => ComponentChildren] | null)[]
  ).filter((row): row is [string, (l: Compared) => ComponentChildren] => row !== null);
  const ask = async (listing: Compared) =>
    kit.status((await kit.message(t.ask(listing.title), { listingId: listing.id })) ? t.asked : t.notAsked);
  useEffect(() => {
    if (refreshed) kit.status(t.refreshed);
  }, [answer]);
  return (
    <>
      <h1>{t.title}</h1>
      {answer.checkIn ? (
        <p class="muted">{t.stay(answer.checkIn, answer.checkOut ?? '', answer.guests || '1')}</p>
      ) : null}
      <div class="grid">
        <table data-columns={String(known.length)}>
          <thead>
            <tr>
              <td />
              {known.map(listing => (
                <th scope="col">
                  <Cover listing={listing} t={t} />
                  <div>{listing.title}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, value]) => (
              <tr>
                <th scope="row">{label}</th>
                {known.map(listing => {
                  const shown = value(listing);
                  return <td data-listing={listing.id}>{shown === null || shown === undefined ? dash : shown}</td>;
                })}
              </tr>
            ))}
            <tr>
              <td />
              {known.map(listing => (
                <td>
                  <button type="button" onClick={() => void ask(listing)}>
                    {t.quote}
                  </button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {listings.length > known.length ? (
        <p class="notice warn" role="status">
          {t.unavailable}
        </p>
      ) : null}
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-comparison',
  tool: 'show_comparison',
  texts: TEXTS,
  argsOf: (_answer, input) => ({ ...input }),
  isAnswer: answer => answer && Array.isArray(answer.listings),
  View: Comparison,
});
