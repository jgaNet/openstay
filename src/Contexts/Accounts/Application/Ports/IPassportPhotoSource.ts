/**
 * What an address holds, for a passport photo sent from an assistant (request: a connector for the avatar photo): the port named for
 * what it decides. Given the public https address of an image (one the person gave, or the temporary address of a file they sent in
 * the conversation), it answers its bytes, or why it gave none as a plain value: an address Akoste may not fetch (`notAllowed`: not
 * https, a host that is not public), one it could not read in time (`unreachable`), or one that holds more than it reads
 * (`tooLarge`). Its adapter guards the fetch as a listing photo's is; the passport then reads the type from the bytes and decides.
 */
export type PassportPhotoFetch =
  { bytes: Uint8Array } | { refused: 'notAllowed' | 'unreachable' | 'tooLarge'; reason: string };

export interface IPassportPhotoSource {
  fetch(url: string): Promise<PassportPhotoFetch>;
}
