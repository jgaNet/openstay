import { IResult } from '@Architecture/Domain';

/**
 * What an address holds (the experience-catalog storm, as for a listing's photos): given the public https address of an image, it
 * answers the bytes it holds and a name for them; the experience then reads the type from the bytes. Its adapter guards the fetch:
 * https only, a public host (never a private, local or link-local address, the host resolved before connecting and a redirect to one
 * refused), a deadline of a few seconds, ten megabytes at most. An address it may not fetch is `PhotoUrlNotAllowed`; one that holds
 * more than ten megabytes is `InvalidPhotoSize`, read no further; one it cannot reach, or that answers nothing in time, is
 * `PhotoUnreachable`.
 */
export interface IExperiencePhotoFetcher {
  fetch(url: string): Promise<IResult<{ bytes: Uint8Array; name: string }>>;
}
