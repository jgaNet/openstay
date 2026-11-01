import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const SCHEME = 'scrypt';

/** The stored form is `scrypt:<salt>:<key>`, both in hex, so the salt travels with the hash. */
export class ScryptPasswordHasher implements IPasswordHasher {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_LENGTH);
    const key = await derive(password, salt);
    return `${SCHEME}:${salt.toString('hex')}:${key.toString('hex')}`;
  }

  async verify(password: string, hash: string | null): Promise<boolean> {
    const [scheme, salt, key] = (hash ?? '').split(':');
    if (scheme !== SCHEME || !salt || !key) {
      await derive(password, Buffer.alloc(SALT_LENGTH)); // the same work, so the answer takes as long
      return false;
    }

    const expected = Buffer.from(key, 'hex');
    const actual = await derive(password, Buffer.from(salt, 'hex'));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, KEY_LENGTH, (error, key) => (error ? reject(error) : resolve(key))),
  );
}
