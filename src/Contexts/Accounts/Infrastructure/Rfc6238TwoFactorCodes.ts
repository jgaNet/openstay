import { createHmac } from 'node:crypto';

import { ITwoFactorCodes } from '@Contexts/Accounts/Application/Ports/ITwoFactorCodes';

import { base32Decode } from './Base32';

/**
 * The time-based codes of RFC 6238 (request 77): HMAC-SHA-1 over the step as eight big-endian bytes, dynamic truncation, six digits
 * with leading zeros kept, sent as a string. The key is the secret, decoded from base32.
 */
export class Rfc6238TwoFactorCodes implements ITwoFactorCodes {
  codeAt(secret: string, step: number): string {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const digest = createHmac('sha1', base32Decode(secret)).update(counter).digest();

    const offset = digest[digest.length - 1] & 0x0f;
    const binary =
      ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
    return String(binary % 1_000_000).padStart(6, '0');
  }
}
