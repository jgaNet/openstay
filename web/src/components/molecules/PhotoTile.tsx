import type { ComponentChildren } from 'preact';

import { Photo as Picture } from '@web/components/atoms/Photo';

export type Photo = { id: string; url: string };

/**
 * One photo of a listing in its place (`li.photo[data-photo]`): the picture, its position, the cover's badge on the first, and
 * what can be done to it below. A picture that cannot be loaded says so (`[data-missing]`) and nothing replaces it, so that the
 * photo can still be moved or removed.
 */
export function PhotoTile({
  photo,
  position,
  alt,
  eager,
  coverLabel,
  missingLabel,
  children,
}: {
  photo: Photo;
  position: number;
  alt: string;
  eager: boolean;
  /** The cover's badge, on the first photo only. */
  coverLabel?: string | null;
  missingLabel: string;
  children: ComponentChildren;
}) {
  return (
    <li class="photo" data-photo={photo.id}>
      <div class="frame">
        <Picture
          src={photo.url}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          missing={{ label: `${missingLabel} (${position})`, text: missingLabel, photoId: photo.id }}
        />
        <span class="position">{String(position)}</span>
        {coverLabel ? <span class="cover">{coverLabel}</span> : null}
      </div>
      {children}
    </li>
  );
}
