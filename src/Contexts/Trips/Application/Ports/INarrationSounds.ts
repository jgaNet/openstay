import { IResult } from '@Architecture/Domain';

/**
 * Where a guide's sounds are kept (ADR 240): the photos' store, under a file name that is not guessed, read by anyone at its public
 * address. A file removed that is already gone is no failure.
 */
export interface INarrationSounds {
  /** Keeps the MP3 under the file name, and answers its public address. */
  keepSound(file: string, bytes: Uint8Array): Promise<IResult<{ url: string }>>;
  /** Removes the file. */
  dropSound(file: string): Promise<IResult<undefined>>;
}
