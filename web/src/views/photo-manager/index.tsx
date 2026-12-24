import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { answerKey } from '@web/view/answerKey';
import { akosteView, type Refusal, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { ListingTitleRow } from '@web/components/molecules/ListingTitleRow';
import { PhotoTile, type Photo } from '@web/components/molecules/PhotoTile';

/**
 * Akoste's photo manager, an MCP Apps view (ADR 135, ADR 232), the first that acts: the photos manage_listing_photos answers for a
 * listing of the host's, in their order, each with what can be done to it — moved before or after another, made the cover, removed
 * (asked twice). Each action is a tool of the server run through the host on the person's gesture (reorder_listing_photos,
 * remove_listing_photo): the same caller, scopes and rules as the model's call, none that runs on an approval (ADR 100). The listing
 * decides: an order it refuses, a photo it no longer has, an account that is not its host are refused by name, and the view shows
 * the refusal. The view keeps the photos the last answer gave and nothing else. Adding photos is the person's request in the
 * conversation (ui/message), where the client takes files or the model opens an upload link.
 */
interface Words extends ViewTexts {
  title: string;
  count: (n: number) => string;
  none: string;
  photo: (i: number, n: number) => string;
  coverBadge: string;
  photoMissing: string;
  before: string;
  after: string;
  makeCover: string;
  remove: string;
  beforeLabel: (i: number) => string;
  afterLabel: (i: number) => string;
  coverLabel: (i: number) => string;
  removeLabel: (i: number) => string;
  confirm: (i: number) => string;
  confirmRemove: string;
  keep: string;
  moved: (i: number, to: number) => string;
  covered: string;
  removed: string;
  working: string;
  add: string;
  ask: (title: string) => string;
  asked: string;
  notAsked: string;
  stale: string;
  status: Record<string, string>;
}

interface Listing {
  id: string;
  title: string;
  status?: string;
  photos?: Photo[];
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement des photos…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Photos actualisées.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé',
    failed: 'L’opération n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: 'Gérer les photos',
    count: n =>
      n > 1 ? `${n} photos, dans l’ordre où les voyageurs les voient` : n === 1 ? '1 photo' : 'Aucune photo',
    none: 'Cette annonce n’a pas encore de photo.',
    photo: (i, n) => `Photo ${i} sur ${n}`,
    coverBadge: 'Couverture',
    photoMissing: 'Photo indisponible',
    before: 'Avant',
    after: 'Après',
    makeCover: 'Couverture',
    remove: 'Retirer',
    beforeLabel: i => `Déplacer la photo ${i} avant la précédente`,
    afterLabel: i => `Déplacer la photo ${i} après la suivante`,
    coverLabel: i => `Mettre la photo ${i} en couverture`,
    removeLabel: i => `Retirer la photo ${i}`,
    confirm: i => `Retirer la photo ${i} ? Les voyageurs ne la verront plus.`,
    confirmRemove: 'Retirer la photo',
    keep: 'Garder',
    moved: (i, to) => `Photo ${i} placée en position ${to}.`,
    covered: 'Photo mise en couverture.',
    removed: 'Photo retirée.',
    working: 'Enregistrement…',
    add: 'Ajouter des photos',
    ask: title => `Je veux ajouter des photos à mon annonce « ${title} ».`,
    asked: 'Demande envoyée dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
    stale: 'Actualisez pour voir les photos telles qu’elles sont.',
    status: { draft: 'Brouillon', published: 'Publiée', suspended: 'Suspendue', archived: 'Archivée' },
  },
  en: {
    loading: 'Loading the photos…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Photos refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused',
    failed: 'The operation did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: 'Manage photos',
    count: n => (n > 1 ? `${n} photos, in the order travellers see them` : n === 1 ? '1 photo' : 'No photo'),
    none: 'This listing has no photo yet.',
    photo: (i, n) => `Photo ${i} of ${n}`,
    coverBadge: 'Cover',
    photoMissing: 'Photo unavailable',
    before: 'Before',
    after: 'After',
    makeCover: 'Cover',
    remove: 'Remove',
    beforeLabel: i => `Move photo ${i} before the previous one`,
    afterLabel: i => `Move photo ${i} after the next one`,
    coverLabel: i => `Make photo ${i} the cover`,
    removeLabel: i => `Remove photo ${i}`,
    confirm: i => `Remove photo ${i}? Travellers will no longer see it.`,
    confirmRemove: 'Remove the photo',
    keep: 'Keep',
    moved: (i, to) => `Photo ${i} moved to position ${to}.`,
    covered: 'Photo made the cover.',
    removed: 'Photo removed.',
    working: 'Saving…',
    add: 'Add photos',
    ask: title => `I want to add photos to my listing “${title}”.`,
    asked: 'Request sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the request on.',
    stale: 'Refresh to see the photos as they are.',
    status: { draft: 'Draft', published: 'Published', suspended: 'Suspended', archived: 'Archived' },
  },
};

/** The ids in their order, the one at `from` moved to `to`. */
const order = (photos: Photo[], from: number, to: number) => {
  const ids = photos.map(photo => photo.id);
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  return ids;
};

/** The control of a photo, by what it does: where the focus goes once the photos are drawn again. */
const control = (id: string, action: string) => `[data-photo="${CSS.escape(id)}"] [data-action="${action}"]`;

function Manager({ data: listing, kit, refreshed }: ViewProps<Listing, Words>) {
  const { t } = kit;
  // As the last answer gave them, the read's or an action's; what waits for a second tap, and the last refusal.
  const [photos, setPhotos] = useState<Photo[]>(() => (Array.isArray(listing.photos) ? listing.photos : []));
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const focusNext = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!focusNext.current) return;
    document.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  });
  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
  }, []);

  // An action, run through the host: what it answers replaces the photos; a refusal is shown by its rule's name.
  const act = async (name: string, args: Record<string, unknown>, said: string, focus?: string) => {
    if (busy) return;
    setBusy(true);
    setRefusal(null);
    kit.status(t.working);
    const outcome = await kit.command<{ photos?: Photo[] }>(name, { listingId: listing.id, ...args });
    setBusy(false);
    setConfirming(null);
    if (outcome.refusal) {
      setRefusal(outcome.refusal);
      kit.status(`${t.refused}${t.colon}${outcome.refusal.error}`);
      return;
    }
    if (Array.isArray(outcome.data?.photos)) setPhotos(outcome.data.photos);
    kit.status(said);
    if (focus) focusNext.current = focus;
  };

  const ask = async () =>
    kit.status((await kit.message(t.ask(listing.title), { listingId: listing.id })) ? t.asked : t.notAsked);

  const tile = (photo: Photo, index: number) => {
    const n = index + 1;
    return (
      <PhotoTile
        key={photo.id}
        photo={photo}
        position={n}
        alt={`${t.photo(n, photos.length)}${index === 0 ? ` (${t.coverBadge})` : ''} – ${listing.title}`}
        eager={index < 4}
        coverLabel={index === 0 ? t.coverBadge : null}
        missingLabel={t.photoMissing}
      >
        {confirming === photo.id ? (
          <div class="confirm" role="group" aria-label={t.removeLabel(n)}>
            <p>{t.confirm(n)}</p>
            <div class="row">
              <button
                type="button"
                class="danger"
                data-action="confirm-remove"
                disabled={busy}
                onClick={() => void act('remove_listing_photo', { photoId: photo.id }, t.removed)}
              >
                {t.confirmRemove}
              </button>
              <button
                type="button"
                data-action="keep"
                disabled={busy}
                onClick={() => {
                  setConfirming(null);
                  focusNext.current = control(photo.id, 'remove');
                }}
              >
                {t.keep}
              </button>
            </div>
          </div>
        ) : (
          <div class="actions">
            <button
              type="button"
              data-action="before"
              aria-label={t.beforeLabel(n)}
              disabled={busy || index === 0}
              onClick={() =>
                void act(
                  'reorder_listing_photos',
                  { photoIds: order(photos, index, index - 1) },
                  t.moved(n, n - 1),
                  control(photo.id, 'before'),
                )
              }
            >
              {`‹ ${t.before}`}
            </button>
            <button
              type="button"
              data-action="after"
              aria-label={t.afterLabel(n)}
              disabled={busy || index === photos.length - 1}
              onClick={() =>
                void act(
                  'reorder_listing_photos',
                  { photoIds: order(photos, index, index + 1) },
                  t.moved(n, n + 1),
                  control(photo.id, 'after'),
                )
              }
            >
              {`${t.after} ›`}
            </button>
            {index > 0 ? (
              <button
                type="button"
                data-action="cover"
                aria-label={t.coverLabel(n)}
                disabled={busy}
                onClick={() => void act('reorder_listing_photos', { photoIds: order(photos, index, 0) }, t.covered)}
              >
                {t.makeCover}
              </button>
            ) : null}
            <button
              type="button"
              data-action="remove"
              aria-label={t.removeLabel(n)}
              disabled={busy}
              onClick={() => {
                setConfirming(photo.id);
                focusNext.current = control(photo.id, 'keep');
              }}
            >
              {t.remove}
            </button>
          </div>
        )}
      </PhotoTile>
    );
  };

  return (
    <>
      <h1>{t.title}</h1>
      <ListingTitleRow
        title={listing.title}
        status={listing.status}
        statusLabel={listing.status ? t.status[listing.status] : undefined}
      />
      <p class="muted" id="count">
        {t.count(photos.length)}
      </p>
      {refusal ? (
        <p class="notice error" role="alert">
          {`${t.refused}${t.colon}${refusal.error}. ${refusal.message || ''} ${t.stale}`}
        </p>
      ) : null}
      {photos.length ? (
        <ol class="grid" aria-label={t.count(photos.length)} aria-busy={busy ? 'true' : 'false'}>
          {photos.map(tile)}
        </ol>
      ) : (
        <p class="notice warn" role="status">
          {t.none}
        </p>
      )}
      <div class="row" style="margin-top: 12px">
        <button type="button" data-action="add" disabled={busy} onClick={() => void ask()}>
          {t.add}
        </button>
      </div>
      <Toolbar />
    </>
  );
}

/** Each answer drawn anew: what waited for a second tap, or the last refusal, belongs to the photos it was about. */
function PhotoManager(props: ViewProps<Listing, Words>) {
  return <Manager key={answerKey(props.data)} {...props} />;
}

akosteView<Listing, Words>({
  appName: 'akoste-photo-manager',
  tool: 'manage_listing_photos',
  texts: TEXTS,
  argsOf: (listing, input) =>
    listing ? { listingId: listing.id } : input.listingId ? { listingId: input.listingId } : null,
  View: PhotoManager,
});
