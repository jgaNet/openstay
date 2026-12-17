/**
 * What became of a photo the backfill of ADR 160 wrote again: `rewritten` through the normaliser, `refused` by it (its bytes do not
 * decode, or are past the limits: kept as they were, and no longer shown to anyone but the listing's own people), or `gone` (the photo
 * was removed from its listing, or its object from the store, before its turn).
 */
export type PhotoRewriteOutcome = 'rewritten' | 'refused' | 'gone';

/** A photo still owed its rewrite: the key of its object in the store, and its type as the listing keeps it (null once removed). */
export interface PhotoOwedRewrite {
  key: string;
  type: string | null;
}

/**
 * The listing photos kept before every photo was written again (ADR 157), each written again once by the backfill (ADR 160): the
 * list was taken when the backfill's table was made, so a photo kept since, normalised already, is not in it. A photo is owed until
 * its outcome is recorded, and recorded once.
 */
export interface IListingPhotoRewrites {
  /** At most `limit` photos still owed, always in the same order. */
  owed(limit: number): Promise<PhotoOwedRewrite[]>;
  /** Records what became of the photo under `key`, at `at`; a photo written again is answered at its new size, `size`. */
  record(key: string, outcome: PhotoRewriteOutcome, at: Date, size?: number): Promise<void>;
}
