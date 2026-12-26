import { randomInt } from 'node:crypto';

import { ITemporaryPasswords } from '@Contexts/Accounts/Application/Ports/ITemporaryPasswords';

/** Letters and digits without those read for one another (0 and O, 1, l and I): 56 signs, about 70 bits for twelve. */
const SIGNS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** Twelve signs drawn by the machine's cryptographic randomness (ADR 237). */
export class RandomTemporaryPasswords implements ITemporaryPasswords {
  propose(): string {
    return Array.from({ length: 12 }, () => SIGNS[randomInt(SIGNS.length)]).join('');
  }
}
