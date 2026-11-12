import { IResult, Result } from '@Architecture/Domain';

import { InvalidTransferProofName, InvalidTransferProofSize, UnsupportedTransferProofType } from './PaymentExceptions';
import { TransferProofType } from './PaymentReadModels';

/**
 * A file sent as proof of a transfer (feature 73): a name of 1 to 255 characters, and bytes of 1 byte to 5 MB whose first bytes say
 * what they are: `%PDF-`, `FF D8 FF` (a JPEG) or the eight bytes of a PNG. The type is read from the bytes, never from the name.
 */
export class TransferProofFile {
  static readonly MAX_NAME = 255;
  static readonly MAX_BYTES = 5_242_880;

  private constructor(
    readonly name: string,
    readonly type: TransferProofType,
    readonly size: number,
  ) {}

  static create(name: unknown, bytes: Uint8Array): IResult<TransferProofFile> {
    if (typeof name !== 'string') return Result.fail(new InvalidTransferProofName(null));
    const length = [...name].length;
    if (length < 1 || length > TransferProofFile.MAX_NAME) return Result.fail(new InvalidTransferProofName(length));
    if (bytes.length < 1 || bytes.length > TransferProofFile.MAX_BYTES) {
      return Result.fail(new InvalidTransferProofSize(bytes.length));
    }
    const type = detect(bytes);
    if (type === null) return Result.fail(new UnsupportedTransferProofType());
    return Result.ok(new TransferProofFile(name, type, bytes.length));
  }
}

function detect(bytes: Uint8Array): TransferProofType | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  return null;
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.length <= bytes.length && prefix.every((byte, index) => bytes[index] === byte);
}
