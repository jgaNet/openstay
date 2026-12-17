import { ExperiencePhotoType } from './ExperiencePhotoFile';

/**
 * A photo of an experience, as the experience keeps it (the experience-catalog storm, as a listing's): what it is and where anyone
 * reads it, never its bytes. The bytes are the object store's, under `key` (an unguessable id in it); `url` is the stable public
 * address the store serves them at; `addedAt` is an ISO 8601 instant. The order of the photos is the organiser's, and the first is
 * the cover. A photo an import added also keeps where it came from, `source` (the provider's name and its id for the file, opaque
 * here), and `sha256`, the hash of the bytes kept, so that the same file or the same bytes are not added twice.
 */
export interface ExperiencePhoto {
  id: string;
  key: string;
  url: string;
  type: ExperiencePhotoType;
  size: number;
  addedAt: string;
  source?: string;
  sha256?: string;
}

/** Where a photo comes from, when an import adds it: an opaque source and the hash of the bytes kept. */
export interface ExperiencePhotoOrigin {
  source: string;
  sha256: string;
}

/** The most photos an experience has. */
export const MAX_EXPERIENCE_PHOTOS = 20;
