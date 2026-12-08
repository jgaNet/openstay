import { IResult } from '@Architecture/Domain';

/**
 * What an address holds (feature listing-photos): the port the assistant's way in goes through, named for what it decides. Given the
 * public https address of an image, it answers the bytes it holds and a name for them; the listing then reads the type from the bytes.
 * Its adapter guards the fetch: https only, a public host (never a private, local or link-local address, the host resolved before
 * connecting and a redirect to one refused), a deadline of a few seconds, ten megabytes at most. An address it may not fetch is
 * `PhotoUrlNotAllowed`; one that holds more than ten megabytes is `InvalidPhotoSize`, the listing's own rule, read no further; one
 * it cannot reach, or that answers nothing within the deadline, is `PhotoUnreachable`.
 */
export interface IPhotoFetcher {
  fetch(url: string): Promise<IResult<{ bytes: Uint8Array; name: string }>>;
}
