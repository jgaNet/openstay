import { useEffect, useRef } from 'preact/hooks';

import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { Photo } from '@web/components/atoms/Photo';
import {
  PhotoCarousel,
  useFailedPhotos,
  type CarouselHandle,
  type CarouselWords,
} from '@web/components/molecules/PhotoCarousel';

/**
 * Akoste's listing gallery, an MCP Apps view (ADR 135, ADR 232): the photos show_listing_photos answers, in the listing's order,
 * the first the cover, each opened in the gallery, its format and size beside it. Presentation only: it asks for them again only
 * through the host (tools/call), after a photo was added, removed or reordered, and then says what changed. It puts no image in
 * place of one that cannot be loaded.
 */
interface Words extends ViewTexts, CarouselWords {
  coverBadge: string;
  count: (n: number) => string;
  order: string;
  open: (i: number, n: number) => string;
  all: string;
  status: Record<string, string>;
  unchanged: string;
  added: (n: number) => string;
  removed: (n: number) => string;
  reordered: string;
  changed: (parts: string[]) => string;
}

interface ListingPhoto {
  id: string;
  url: string;
  type?: string;
  size?: number;
}

interface Answer {
  id: string;
  title: string;
  status: string;
  photos?: ListingPhoto[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement des photos…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé de montrer ces photos',
    failed: 'Les photos n’ont pas pu être chargées.',
    cancelled: 'L’affichage a été annulé.',
    colon: ' : ',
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
    coverBadge: 'Couverture',
    count: n => (n > 1 ? `${n} photos` : n === 1 ? '1 photo' : 'Aucune photo'),
    order: 'Dans l’ordre où les voyageurs les voient ; la première est la couverture.',
    open: (i, n) => `Ouvrir la photo ${i} sur ${n}`,
    all: 'Toutes les photos',
    status: { draft: 'Brouillon', published: 'Publiée', suspended: 'Suspendue', archived: 'Archivée' },
    unchanged: 'Galerie actualisée : rien n’a changé.',
    added: n => (n > 1 ? `${n} photos ajoutées` : '1 photo ajoutée'),
    removed: n => (n > 1 ? `${n} photos retirées` : '1 photo retirée'),
    reordered: 'ordre modifié',
    changed: parts => `Galerie actualisée : ${parts.join(', ')}.`,
  },
  en: {
    loading: 'Loading the photos…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused to show these photos',
    failed: 'The photos could not be loaded.',
    cancelled: 'The display was cancelled.',
    colon: ': ',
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
    coverBadge: 'Cover',
    count: n => (n > 1 ? `${n} photos` : n === 1 ? '1 photo' : 'No photos'),
    order: 'In the order travellers see them; the first is the cover.',
    open: (i, n) => `Open photo ${i} of ${n}`,
    all: 'All the photos',
    status: { draft: 'Draft', published: 'Published', suspended: 'Suspended', archived: 'Archived' },
    unchanged: 'Gallery refreshed: nothing changed.',
    added: n => (n > 1 ? `${n} photos added` : '1 photo added'),
    removed: n => (n > 1 ? `${n} photos removed` : '1 photo removed'),
    reordered: 'order changed',
    changed: parts => `Gallery refreshed: ${parts.join(', ')}.`,
  },
};

/** What changed between two answers, by the photos' ids: added, removed, and whether those kept moved. */
function changes(before: ListingPhoto[], after: ListingPhoto[], t: Words) {
  const was = before.map(photo => photo.id);
  const is = after.map(photo => photo.id);
  const added = is.filter(id => !was.includes(id)).length;
  const removed = was.filter(id => !is.includes(id)).length;
  const kept = is.filter(id => was.includes(id));
  const reordered = kept.join() !== was.filter(id => is.includes(id)).join();
  const parts = [added && t.added(added), removed && t.removed(removed), reordered && t.reordered].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length ? t.changed(parts) : t.unchanged;
}

const format = (type?: string) =>
  typeof type === 'string' && type.startsWith('image/') ? type.slice(6).toUpperCase() : type;

function ListingGallery({ data: listing, kit, before, refreshed }: ViewProps<Answer, Words>) {
  const { t } = kit;
  const photos = Array.isArray(listing.photos) ? listing.photos : [];
  const failed = useFailedPhotos(photos);
  const viewer = useRef<CarouselHandle>(null);
  const changed = refreshed && before && Array.isArray(before.photos) ? changes(before.photos, photos, t) : null;
  useEffect(() => {
    if (changed) kit.status(changed);
  }, [listing, refreshed]);
  const open = (index: number) => {
    const handle = viewer.current;
    if (!handle) return;
    handle.show(index);
    handle.section?.scrollIntoView({ block: 'nearest' });
    handle.section?.focus({ preventScroll: true });
  };
  return (
    <>
      <h1>{listing.title}</h1>
      <div class="row">
        <span class="muted">{t.count(photos.length)}</span>
        <span class="badge" data-status={listing.status}>
          {t.status[listing.status] || listing.status}
        </span>
      </div>
      {changed ? (
        <p class="notice changes" role="status">
          {changed}
        </p>
      ) : null}
      <PhotoCarousel
        photos={photos}
        title={listing.title}
        words={t}
        start={0}
        failed={failed}
        handle={viewer}
        onResize={kit.resized}
      />
      {photos.length ? (
        <>
          <h2>{t.all}</h2>
          <p class="muted">{t.order}</p>
          <ol class="grid" aria-label={t.all}>
            {photos.map((photo, index) => (
              <li key={`${index}:${photo.id}`} data-position={index + 1}>
                <button
                  type="button"
                  class="tile"
                  aria-label={t.open(index + 1, photos.length)}
                  onClick={() => open(index)}
                >
                  <Photo
                    src={photo.url}
                    alt={`${t.photo(index + 1, photos.length)}${index === 0 ? ` (${t.cover})` : ''} – ${listing.title}`}
                    loading={index < 4 ? 'eager' : 'lazy'}
                    decoding="async"
                    photoId={photo.id}
                    missing={{ label: t.photoMissing, text: t.photoMissing, photoId: photo.id }}
                    failed={failed.has(photo.id)}
                    onFailed={() => failed.fail(photo.id)}
                  />
                </button>
                <span class="position" aria-hidden="true">
                  {String(index + 1)}
                </span>
                {index === 0 ? <span class="cover">{t.coverBadge}</span> : null}
                <p class="meta muted">
                  {[format(photo.type), photo.size ? kit.bytes(photo.size) : null].filter(Boolean).join(' · ')}
                </p>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-listing-gallery',
  tool: 'show_listing_photos',
  texts: TEXTS,
  argsOf: (listing, input) => {
    const listingId = (listing && listing.id) || input.listingId;
    return listingId ? { listingId } : undefined;
  },
  View: ListingGallery,
});
