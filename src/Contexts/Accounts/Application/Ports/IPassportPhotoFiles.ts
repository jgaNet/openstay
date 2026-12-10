/**
 * Where the bytes of the passport photos are kept (ADR 145): never a public address, since a photo is shown only to whom the
 * passport is shown. Its writes join the unit of work of the command that makes them, so nothing of a refused photo is kept and
 * nothing of a replaced or erased one stays.
 */
export interface IPassportPhotoFiles {
  put(photoId: string, file: { type: string; bytes: Uint8Array }): Promise<void>;
  delete(photoIds: string[]): Promise<void>;
}
