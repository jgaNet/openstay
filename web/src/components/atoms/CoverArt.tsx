/** A card's cover (the site's `.cover`): its photo, or the drawn scene of the site's sprite (`#sc-sea`, `#sc-city`…). */
export function CoverArt({ url, scene }: { url?: string | null; scene: string }) {
  if (url) return <img src={url} alt="" loading="lazy" class="cover-photo" />;
  return (
    <svg aria-hidden="true">
      <use href={`#sc-${scene}`} />
    </svg>
  );
}

/** The scene a listing without a photo is drawn with, from its id (the site's choice). */
export const sceneOf = (id: string) => ['sea', 'mount', 'city', 'field'][(id.charCodeAt(0) || 0) % 4];
