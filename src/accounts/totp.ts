import { createHmac, timingSafeEqual } from 'node:crypto';

/** The alphabet of base32 (RFC 4648), in the order its values take. */
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** A time-based code's step, in seconds (RFC 6238). */
export const TOTP_STEP_SECONDS = 30;
/** The digits of a code. */
export const TOTP_DIGITS = 6;
/** The bytes of a new secret: 160 bits, which is 32 base32 characters without padding. */
export const SECRET_BYTES = 20;

/** Encodes bytes in base32 (RFC 4648) without padding. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let text = '';
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      text += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    text += BASE32[(value << (5 - bits)) & 31];
  }
  return text;
}

/** Decodes base32 (RFC 4648, without padding) back to bytes. Throws on a character outside the alphabet. */
export function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of text) {
    const index = BASE32.indexOf(char);
    if (index < 0) {
      throw new Error('not base32');
    }
    value = ((value << 5) | index) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** The step (RFC 6238) of the machine's time `nowMs`: whole steps of 30 seconds from the Unix epoch. */
export function stepAt(nowMs: number): number {
  return Math.floor(nowMs / (TOTP_STEP_SECONDS * 1000));
}

/** The six-digit code of `secret` for `step`: HMAC-SHA-1 over the step, truncated as RFC 4226 says, as a string. */
export function codeAt(secret: Uint8Array, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

/**
 * The step a code is accepted for at the machine's time `nowMs`: the step of now, or the step just before or just after it,
 * whichever the code is the code of. A step no later than `lastStep` is refused, so a code is used once and so is any earlier one.
 * Returns `undefined` when the code is of none of those steps.
 */
export function acceptedStep(
  secret: Uint8Array,
  code: string,
  lastStep: number | null,
  nowMs: number,
): number | undefined {
  const given = Buffer.from(code);
  const current = stepAt(nowMs);
  for (const step of [current + 1, current, current - 1]) {
    if (lastStep !== null && step <= lastStep) {
      continue;
    }
    const expected = Buffer.from(codeAt(secret, step));
    if (expected.length === given.length && timingSafeEqual(expected, given)) {
      return step;
    }
  }
  return undefined;
}
