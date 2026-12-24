import type { Ref } from 'preact';
import { useImperativeHandle, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';

import { MissingPhoto, Photo } from '@web/components/atoms/Photo';

export interface CarouselPhoto {
  id: string;
  url: string;
}

/** The words of the carousel, in the person's language. */
export interface CarouselWords {
  noPhotos: string;
  photoMissing: string;
  photosMissing: (count: number) => string;
  photo: (index: number, count: number) => string;
  previous: string;
  next: string;
  gallery: string;
  cover: string;
}

/** What a caller does with the carousel: show a photo (a tile of a grid opens it). */
export interface CarouselHandle {
  show(index: number): void;
  section: HTMLElement | null;
}

/** The photos that could not be loaded, by id, for the answer they came with: a new answer tries them again. */
export interface FailedPhotos {
  has(id: string): boolean;
  count(photos: CarouselPhoto[]): number;
  fail(id: string): void;
}

/** The photos of `photos` that failed, shared by every image that shows one of them (the carousel, a grid beside it). */
export function useFailedPhotos(photos: CarouselPhoto[]): FailedPhotos {
  const kept = useRef<{ of: CarouselPhoto[]; ids: Set<string> }>({ of: photos, ids: new Set() });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  if (kept.current.of !== photos) kept.current = { of: photos, ids: new Set() };
  const ids = kept.current.ids;
  return {
    has: id => ids.has(id),
    count: list => list.filter(photo => ids.has(photo.id)).length,
    fail: id => {
      if (ids.has(id)) return;
      ids.add(id);
      redraw(0);
    },
  };
}

// The frame is 3:2. A photo close to that shape fills it; any other (a portrait, a panorama) is shown whole, on a blurred copy
// of itself, so that what the host framed is never cut (the stage's data-fit, read by the stylesheet).
const FRAME = 3 / 2;
const fitOf = (img: HTMLImageElement) => {
  const ratio = img.naturalWidth / img.naturalHeight;
  return ratio > 0 ? (Math.abs(Math.log(ratio / FRAME)) < 0.12 ? 'cover' : 'contain') : undefined;
};

/** The blurred copy of the photo behind it; it says nothing to a screen reader, and goes when it cannot be loaded. */
function Backdrop({ url }: { url: string }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <img
      class="backdrop"
      src={url}
      alt=""
      aria-hidden="true"
      decoding="async"
      referrerpolicy="no-referrer"
      onError={() => setGone(true)}
    />
  );
}

/**
 * The photos of a listing as the assistant's views show them (`.gallery`): one on the stage, in its 3:2 frame or whole on its
 * blurred copy, with its counter and the buttons to the previous and the next; the others as thumbnails below, lazily loaded; the
 * arrow keys move through them. A photo that cannot be loaded is said to be missing, on the stage and in the thumbnails, and the
 * warning under them counts them; nothing is put in their place. `start` is the photo shown for each new set of photos; without it,
 * the one shown stays shown. A view's, not the site's PhotoGallery: that one is links a lightbox opens, this one moves in place.
 */
export function PhotoCarousel({
  photos,
  title,
  words: t,
  start,
  failed: shared,
  handle,
  onResize,
}: {
  photos: CarouselPhoto[];
  /** What the photos are of, in each one's text. */
  title: string;
  words: CarouselWords;
  start?: number;
  /** The failures, when images beside the carousel show the same photos. */
  failed?: FailedPhotos;
  handle?: Ref<CarouselHandle>;
  /** Its height may have changed (a photo loaded or failed). */
  onResize?: () => void;
}) {
  const own = useFailedPhotos(photos);
  const failed = shared ?? own;
  const position = useRef<{ of: CarouselPhoto[] | null; index: number }>({ of: null, index: 0 });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const section = useRef<HTMLElement>(null);
  const count = photos.length;
  if (position.current.of !== photos) {
    position.current = { of: photos, index: Math.max(0, Math.min(start ?? position.current.index, count - 1)) };
  }
  const shown = position.current.index;
  const show = (index: number) => {
    if (!count) return;
    position.current.index = (index + count) % count;
    redraw(0);
  };
  useImperativeHandle(handle ?? null, () => ({ show, section: section.current }), [photos]);

  const [fit, setFit] = useState<{ key: string; fit?: string }>({ key: '' });
  const photo = photos[shown];
  const key = photo ? `${shown}:${photo.id}:${photo.url}` : '';
  const main = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const img = main.current;
    if (img && img.complete && img.naturalWidth) setFit({ key, fit: fitOf(img) });
  }, [key]);

  if (!count)
    return (
      <p class="notice warn" role="status">
        {t.noPhotos}
      </p>
    );

  const altOf = (index: number) => `${t.photo(index + 1, count)}${index === 0 ? ` (${t.cover})` : ''} – ${title}`;
  const fail = (id: string) => {
    failed.fail(id);
    onResize?.();
  };
  const missingCount = failed.count(photos);
  const shownFailed = failed.has(photo.id);
  return (
    <section
      class="gallery"
      aria-label={t.gallery}
      tabIndex={0}
      ref={section}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          show(shown - 1);
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          show(shown + 1);
        }
      }}
    >
      <div class="stage" data-fit={fit.key === key ? fit.fit : undefined}>
        {shownFailed ? null : <Backdrop key={key} url={photo.url} />}
        {shownFailed ? (
          <MissingPhoto label={t.photoMissing} text={t.photoMissing} photoId={photo.id} />
        ) : (
          <img
            key={key}
            ref={main}
            class="photo"
            src={photo.url}
            alt={altOf(shown)}
            loading="eager"
            decoding="async"
            referrerpolicy="no-referrer"
            data-photo={photo.id}
            onLoad={event => {
              setFit({ key, fit: fitOf(event.currentTarget) });
              onResize?.();
            }}
            onError={() => fail(photo.id)}
          />
        )}
        <span class="counter" aria-live="polite">
          {t.photo(shown + 1, count)}
        </span>
        {count > 1 ? (
          <button type="button" class="nav prev" aria-label={t.previous} onClick={() => show(shown - 1)}>
            ‹
          </button>
        ) : null}
        {count > 1 ? (
          <button type="button" class="nav next" aria-label={t.next} onClick={() => show(shown + 1)}>
            ›
          </button>
        ) : null}
      </div>
      {count > 1 ? (
        <div class="thumbs" role="list" aria-label={t.gallery}>
          {photos.map((each, index) => (
            <div role="listitem" key={`${index}:${each.id}`}>
              <button
                type="button"
                class="thumb"
                aria-label={t.photo(index + 1, count)}
                aria-current={String(index === shown) as 'true' | 'false'}
                onClick={() => show(index)}
              >
                <Photo
                  class="photo"
                  src={each.url}
                  alt={altOf(index)}
                  photoId={each.id}
                  loading="lazy"
                  decoding="async"
                  missing={{ label: `${t.photoMissing} (${index + 1})`, text: t.photoMissing, photoId: each.id }}
                  failed={failed.has(each.id)}
                  onFailed={() => fail(each.id)}
                  onLoaded={onResize}
                />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <p class="notice warn" role="status" hidden={!missingCount}>
        {missingCount ? t.photosMissing(missingCount) : ''}
      </p>
    </section>
  );
}
