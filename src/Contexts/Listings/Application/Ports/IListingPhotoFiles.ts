import { IResult } from '@Architecture/Domain';

/**
 * The object store the photos of the listings are kept in (feature listing-photos): the listing holds what each photo is and where it
 * is read, the store holds its bytes under a key and serves them at a stable public address. The store is an outside system — a bucket
 * of Google Cloud Storage in production — so nothing here knows which: a refusal, a silence or an answer that cannot be read is a
 * failed Result, and a server with no store configured answers `PhotosNotConfigured` to every put.
 */
export interface IListingPhotoFiles {
  /** Keeps the bytes under `key`, served from then on at the public address answered; the same key put again is replaced. */
  put(key: string, file: { type: string; bytes: Uint8Array }): Promise<IResult<{ url: string }>>;
  /**
   * The bytes kept under `key` and their type, or null when there is no such object: what the backfill of ADR 160 writes again. A
   * store that does not answer is a failed Result.
   */
  read(key: string): Promise<IResult<{ type: string; bytes: Uint8Array } | null>>;
  /** Removes the object under `key`; one already gone is no failure. */
  remove(key: string): Promise<IResult<undefined>>;
}
