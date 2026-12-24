import { useState } from 'preact/hooks';

/**
 * A photo that is not there (`.missing`): said in words, as an image to a screen reader, and nothing put in its place. `photoId`,
 * when given, is its `data-missing`, the photo it stands for.
 */
export function MissingPhoto({ label, text, photoId }: { label: string; text: string; photoId?: string }) {
  return (
    <div class="missing" role="img" aria-label={label} data-missing={photoId}>
      {text}
    </div>
  );
}

/**
 * A photo from its address, the referrer kept to the page: one that cannot be loaded (gone, expired, from an origin the frame's
 * policy does not name) becomes a MissingPhoto, never a stand-in image. Whether it failed is its own, or the caller's (`failed`,
 * `onFailed`) when several images show the same photo.
 */
export function Photo({
  src,
  alt,
  class: className,
  photoId,
  loading,
  decoding,
  missing,
  failed,
  onFailed,
  onLoaded,
}: {
  src: string;
  alt: string;
  class?: string;
  /** Its `data-photo`. */
  photoId?: string;
  loading?: 'eager' | 'lazy';
  decoding?: 'async';
  /** What it says when it cannot be loaded; `photoId` is its `data-missing`. */
  missing: { label: string; text: string; photoId?: string };
  failed?: boolean;
  onFailed?: () => void;
  onLoaded?: (img: HTMLImageElement) => void;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  if (failed ?? broken === src) return <MissingPhoto {...missing} />;
  return (
    <img
      class={className}
      src={src}
      alt={alt}
      loading={loading}
      decoding={decoding}
      referrerpolicy="no-referrer"
      data-photo={photoId}
      onError={() => {
        setBroken(src);
        onFailed?.();
      }}
      onLoad={event => onLoaded?.(event.currentTarget)}
    />
  );
}
