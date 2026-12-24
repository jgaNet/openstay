import { useEffect } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { PhotoCarousel, type CarouselPhoto, type CarouselWords } from '@web/components/molecules/PhotoCarousel';

/**
 * Akoste's listing preview, an MCP Apps view (ADR 135, ADR 232): the answer of show_listing_preview as travellers will see it, its
 * photos in a gallery. Presentation only: it shows what the tool answered, and asks for more only through the host. Text written by
 * the host is put in the page as text, never as markup.
 */
interface Words extends ViewTexts, CarouselWords {
  refreshed: string;
  perNight: string;
  price: string;
  cleaning: string;
  guests: (n: number) => string;
  bedrooms: (n: number) => string;
  beds: (n: number) => string;
  bathrooms: (n: number) => string;
  description: string;
  noDescription: string;
  amenities: string;
  noAmenities: string;
  rules: string;
  pets: string;
  smoking: string;
  events: string;
  allowed: string;
  notAllowed: string;
  arrival: string;
  departure: string;
  stay: string;
  nights: (min: number, max: number) => string;
  cancellation: string;
  policy: Record<string, string>;
  status: Record<string, string>;
  draftNotice: string;
  rating: (score: string, count: number) => string;
  noRating: string;
  example: string;
}

interface Listing {
  id: string;
  title: string;
  description?: string | null;
  city?: string | null;
  country?: string | null;
  capacity: number;
  bedrooms?: number | null;
  beds?: number | null;
  bathrooms?: number | null;
  nightlyPrice: number;
  cleaningFee?: number | null;
  currency: string;
  cancellationPolicy: string;
  status: string;
  minNights: number;
  maxNights: number;
  amenities?: string[];
  houseRules?: {
    pets: boolean;
    smoking: boolean;
    events: boolean;
    checkInFrom: string;
    checkOutBefore: string;
  } | null;
  rating?: { overall: number; count: number } | null;
  example?: boolean;
  photos?: CarouselPhoto[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement de l’annonce…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Annonce actualisée.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé de montrer cette annonce',
    failed: 'L’annonce n’a pas pu être chargée.',
    cancelled: 'L’affichage a été annulé.',
    noPhotos: 'Aucune photo pour l’instant : l’annonce n’en montre aucune, et aucune image n’est mise à leur place.',
    photoMissing: 'Photo indisponible',
    photosMissing: n =>
      n > 1
        ? `${n} photos n’ont pas pu être chargées : leur adresse a peut-être expiré ou n’est plus accessible. Aucune image n’est mise à leur place.`
        : '1 photo n’a pas pu être chargée : son adresse a peut-être expiré ou n’est plus accessible. Aucune image n’est mise à sa place.',
    photo: (i, n) => `Photo ${i} sur ${n}`,
    previous: 'Photo précédente',
    next: 'Photo suivante',
    gallery: 'Photos de l’annonce',
    cover: 'couverture',
    perNight: 'par nuit',
    price: 'Prix',
    colon: ' : ',
    cleaning: 'Ménage',
    guests: n => `${n} voyageur${n > 1 ? 's' : ''}`,
    bedrooms: n => `${n} chambre${n > 1 ? 's' : ''}`,
    beds: n => `${n} lit${n > 1 ? 's' : ''}`,
    bathrooms: n => `${n} salle${n > 1 ? 's' : ''} de bain`,
    description: 'Description',
    noDescription: 'Pas encore de description.',
    amenities: 'Équipements',
    noAmenities: 'Aucun équipement déclaré.',
    rules: 'Règlement',
    pets: 'Animaux',
    smoking: 'Fumer',
    events: 'Fêtes et événements',
    allowed: 'autorisés',
    notAllowed: 'interdits',
    arrival: 'Arrivée à partir de',
    departure: 'Départ avant',
    stay: 'Séjour',
    nights: (min, max) => `de ${min} à ${max} nuits`,
    cancellation: 'Annulation',
    policy: { flexible: 'flexible', moderate: 'modérée', strict: 'stricte' },
    status: { draft: 'Brouillon', published: 'Publiée', suspended: 'Suspendue', archived: 'Archivée' },
    draftNotice: 'Cette annonce n’est pas publiée : seuls son hôte et son organisation la voient.',
    rating: (score, count) => `${score} / 5 · ${count} avis`,
    noRating: 'Pas encore d’avis',
    example: 'Annonce de démonstration : elle ne peut pas être réservée.',
  },
  en: {
    loading: 'Loading the listing…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Listing refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused to show this listing',
    failed: 'The listing could not be loaded.',
    cancelled: 'The display was cancelled.',
    noPhotos: 'No photos yet: the listing shows none, and no image is put in their place.',
    photoMissing: 'Photo unavailable',
    photosMissing: n =>
      n > 1
        ? `${n} photos could not be loaded: their addresses may have expired or may no longer be reachable. No image is put in their place.`
        : '1 photo could not be loaded: its address may have expired or may no longer be reachable. No image is put in its place.',
    photo: (i, n) => `Photo ${i} of ${n}`,
    previous: 'Previous photo',
    next: 'Next photo',
    gallery: 'Photos of the listing',
    cover: 'cover',
    perNight: 'per night',
    price: 'Price',
    colon: ': ',
    cleaning: 'Cleaning',
    guests: n => `${n} guest${n > 1 ? 's' : ''}`,
    bedrooms: n => `${n} bedroom${n > 1 ? 's' : ''}`,
    beds: n => `${n} bed${n > 1 ? 's' : ''}`,
    bathrooms: n => `${n} bathroom${n > 1 ? 's' : ''}`,
    description: 'Description',
    noDescription: 'No description yet.',
    amenities: 'Amenities',
    noAmenities: 'No amenity declared.',
    rules: 'House rules',
    pets: 'Pets',
    smoking: 'Smoking',
    events: 'Parties and events',
    allowed: 'allowed',
    notAllowed: 'not allowed',
    arrival: 'Check-in from',
    departure: 'Check-out before',
    stay: 'Stay',
    nights: (min, max) => `${min} to ${max} nights`,
    cancellation: 'Cancellation',
    policy: { flexible: 'flexible', moderate: 'moderate', strict: 'strict' },
    status: { draft: 'Draft', published: 'Published', suspended: 'Suspended', archived: 'Archived' },
    draftNotice: 'This listing is not published: only its host and their organisation see it.',
    rating: (score, count) => `${score} / 5 · ${count} review${count > 1 ? 's' : ''}`,
    noRating: 'No reviews yet',
    example: 'Demo listing: it cannot be booked.',
  },
};

/** What the house rules say, and the stay and its cancellation, as a list of terms. */
function Terms({ listing: l, t }: { listing: Listing; t: Words }) {
  const rules = l.houseRules;
  const allowed = (yes: boolean) => (yes ? t.allowed : t.notAllowed);
  return (
    <dl>
      {rules ? (
        <>
          <dt>{t.pets}</dt>
          <dd>{allowed(rules.pets)}</dd>
          <dt>{t.smoking}</dt>
          <dd>{allowed(rules.smoking)}</dd>
          <dt>{t.events}</dt>
          <dd>{allowed(rules.events)}</dd>
          <dt>{t.arrival}</dt>
          <dd>{rules.checkInFrom}</dd>
          <dt>{t.departure}</dt>
          <dd>{rules.checkOutBefore}</dd>
        </>
      ) : null}
      <dt>{t.stay}</dt>
      <dd>{t.nights(l.minNights, l.maxNights)}</dd>
      <dt>{t.cancellation}</dt>
      <dd>{t.policy[l.cancellationPolicy] || l.cancellationPolicy}</dd>
    </dl>
  );
}

function ListingPreview({ data: l, kit, refreshed }: ViewProps<Listing, Words>) {
  const { t } = kit;
  const photos = Array.isArray(l.photos) ? l.photos : [];
  const details = [
    t.guests(l.capacity),
    l.bedrooms != null && t.bedrooms(l.bedrooms),
    l.beds != null && t.beds(l.beds),
    l.bathrooms != null && t.bathrooms(l.bathrooms),
  ].filter(Boolean);
  useEffect(() => {
    if (refreshed) kit.status(t.refreshed);
  }, [l]);
  return (
    <>
      {l.status !== 'published' ? (
        <p class="notice warn" role="status">
          {t.draftNotice}
        </p>
      ) : null}
      {l.example ? (
        <p class="notice warn" role="status">
          {t.example}
        </p>
      ) : null}
      <PhotoCarousel photos={photos} title={l.title} words={t} onResize={kit.resized} />
      <div class="columns">
        <section>
          <h1>{l.title}</h1>
          <div class="row">
            <span class="muted">{[l.city, l.country].filter(Boolean).join(', ')}</span>
            <span class="badge" data-status={l.status}>
              {t.status[l.status] || l.status}
            </span>
          </div>
          <p class="muted">{details.join(' · ')}</p>
          <p class="muted">{l.rating ? t.rating(kit.score(l.rating.overall), l.rating.count) : t.noRating}</p>
          <h2>{t.description}</h2>
          <p class="description">{l.description || t.noDescription}</p>
          <h2>{t.amenities}</h2>
          {Array.isArray(l.amenities) && l.amenities.length ? (
            <ul class="chips">
              {l.amenities.map(amenity => (
                <li>{amenity.replaceAll('-', ' ')}</li>
              ))}
            </ul>
          ) : (
            <p class="muted">{t.noAmenities}</p>
          )}
        </section>
        <section>
          <h2>{t.price}</h2>
          <p>
            <span class="price">{kit.money(l.nightlyPrice, l.currency)}</span> <span class="muted">{t.perNight}</span>
          </p>
          {l.cleaningFee ? (
            <p class="muted">{`${t.cleaning}${t.colon}${kit.money(l.cleaningFee, l.currency)}`}</p>
          ) : null}
          <h2>{t.rules}</h2>
          <Terms listing={l} t={t} />
        </section>
      </div>
      <Toolbar />
    </>
  );
}

akosteView<Listing, Words>({
  appName: 'akoste-listing-preview',
  tool: 'show_listing_preview',
  texts: TEXTS,
  argsOf: (listing, input) => {
    const listingId = (listing && listing.id) || input.listingId;
    return listingId ? { listingId, ...(input.language ? { language: input.language } : {}) } : undefined;
  },
  View: ListingPreview,
});
