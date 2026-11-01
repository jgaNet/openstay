import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { Password } from '@Contexts/Accounts/Domain/Account/Password';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

/** `scrypt$<salt>$<key>`, in base64: a salted, slow hash, compared in constant time. */
export class ScryptPasswordHasher implements IPasswordHasher {
  static readonly KEY_LENGTH = 64;

  async hash(password: Password): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(password.value, salt, ScryptPasswordHasher.KEY_LENGTH);
    return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
  }

  async matches(password: string, hash: string): Promise<boolean> {
    const [scheme, salt, key] = hash.split('$');
    if (scheme !== 'scrypt' || !salt || !key) return false;
    const expected = Buffer.from(key, 'base64');
    const actual = await derive(password, Buffer.from(salt, 'base64'), expected.length);
    return timingSafeEqual(expected, actual);
  }
}
