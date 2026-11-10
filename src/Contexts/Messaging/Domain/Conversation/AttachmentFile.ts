import { IResult, Result } from '@Architecture/Domain';

import { InvalidAttachmentName, InvalidAttachmentSize, UnsupportedAttachmentType } from './ConversationExceptions';

/** The types a file may have. The type is read from the file's first bytes, never from its name. */
export const ATTACHMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];

/**
 * A file as it may be uploaded: a name of 1 to 200 characters, and bytes of 1 byte to 5 MB whose first bytes say what they are: `%PDF-`,
 * `FF D8 FF` (a JPEG) or the eight bytes of a PNG. A PNG named `plan.pdf` is a PNG; anything else is refused.
 */
export class AttachmentFile {
  static readonly MAX_NAME = 200;
  static readonly MAX_BYTES = 5_242_880;

  private constructor(
    readonly name: string,
    readonly type: AttachmentType,
    readonly size: number,
  ) {}

  static create(name: unknown, bytes: Uint8Array): IResult<AttachmentFile> {
    if (typeof name !== 'string') return Result.fail(new InvalidAttachmentName(null));
    const length = [...name].length;
    if (length < 1 || length > AttachmentFile.MAX_NAME) return Result.fail(new InvalidAttachmentName(length));
    if (bytes.length < 1 || bytes.length > AttachmentFile.MAX_BYTES) {
      return Result.fail(new InvalidAttachmentSize(bytes.length));
    }
    const type = detect(bytes);
    if (type === null) return Result.fail(new UnsupportedAttachmentType());
    return Result.ok(new AttachmentFile(name, type, bytes.length));
  }

  /** Whether a stored type is one of the types a file may have. */
  static isType(value: string): value is AttachmentType {
    return (ATTACHMENT_TYPES as readonly string[]).includes(value);
  }
}

function detect(bytes: Uint8Array): AttachmentType | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  return null;
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.length <= bytes.length && prefix.every((byte, index) => bytes[index] === byte);
}
