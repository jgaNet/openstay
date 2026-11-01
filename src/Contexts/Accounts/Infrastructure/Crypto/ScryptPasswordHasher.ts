import { randomBytes, scrypt, timingSafeEqual, ScryptOptions } from 'node:crypto';

import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';

const KEY_LENGTH = 64;
const OPTIONS: ScryptOptions = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** Passwords hashed with scrypt and a random salt, stored as `scrypt$<salt>$<key>` (base64). */
export class ScryptPasswordHasher implements IPasswordHasher {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(password, salt);
    return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
  }

  async matches(password: string, stored: string): Promise<boolean> {
    const [scheme, salt, expected] = stored.split('$');
    if (scheme !== 'scrypt' || !salt || !expected) return false;

    const key = await derive(password, Buffer.from(salt, 'base64'));
    const wanted = Buffer.from(expected, 'base64');
    return wanted.length === key.length && timingSafeEqual(key, wanted);
  }
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, KEY_LENGTH, OPTIONS, (error, key) => (error ? reject(error) : resolve(key))),
  );
}
