import { S } from '@web/lib/akoste';

/**
 * The photos of a listing or a room type (`.gallery`): the first one large, the others as thumbnails, each a link to its photo
 * (lightbox.js opens them full screen). A link is only ever made to an http(s) address; none, the link leads nowhere.
 */
export function PhotoGallery({ photos, alt }: { photos: { url: string }[]; alt: string }) {
  const link = (url: string) => S().followable(url) || '#';
  return (
    <div class="gallery">
      <a class="gallery-main" href={link(photos[0].url)} target="_blank" rel="noopener">
        <img src={photos[0].url} alt={alt} />
      </a>
      {photos.length > 1 ? (
        <div class="gallery-thumbs">
          {photos.slice(1).map((ph, i) => (
            <a key={i} href={link(ph.url)} target="_blank" rel="noopener">
              <img src={ph.url} alt="" loading="lazy" />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
