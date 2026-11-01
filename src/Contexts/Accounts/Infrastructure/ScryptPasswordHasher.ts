import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';

/** Hashes passwords with scrypt and a random salt; the stored form names its scheme, salt and digest. */
export class ScryptPasswordHasher implements IPasswordHasher {
  hash(password: string): string {
    const salt = randomBytes(16).toString('hex');
    return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  }

  verify(password: string, stored: string): boolean {
    const [scheme, salt, digest] = stored.split('$');
    if (scheme !== 'scrypt' || !salt || !digest) return false;

    const expected = Buffer.from(digest, 'hex');
    const actual = scryptSync(password, salt, expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}
