/** The largest file a conversation takes, in bytes: 5 MB. */
export const MAX_ATTACHMENT_BYTES = 5_242_880;

/** A file name is 1 to this many characters. */
export const MAX_NAME_CHARACTERS = 200;

/** The types a file may have. A file is one of these by its first bytes, whatever its name says. */
export type AttachmentType = 'application/pdf' | 'image/jpeg' | 'image/png';

/** The first bytes of each type, each with the type it marks. */
const SIGNATURES: { type: AttachmentType; bytes: Buffer }[] = [
  { type: 'application/pdf', bytes: Buffer.from('%PDF-', 'ascii') },
  { type: 'image/jpeg', bytes: Buffer.from([0xff, 0xd8, 0xff]) },
  { type: 'image/png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
];

/** The type of a file, read from its first bytes, or `undefined` when it is none of the types a conversation takes. */
export function typeOf(content: Buffer): AttachmentType | undefined {
  return SIGNATURES.find(({ bytes }) => content.subarray(0, bytes.length).equals(bytes))?.type;
}

/** Whether a file name is 1 to 200 characters (code points, so an emoji counts once). */
export function isValidName(name: string): boolean {
  const characters = [...name].length;
  return characters >= 1 && characters <= MAX_NAME_CHARACTERS;
}
