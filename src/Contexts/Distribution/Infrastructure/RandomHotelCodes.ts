import { randomBytes } from 'node:crypto';

import { IHotelCodes } from '@Contexts/Distribution/Application/Ports/IHotelCodes';

/** Forty lowercase hexadecimal digits from the operating system's random source: 160 bits of secret (ADR 162). */
export class RandomHotelCodes implements IHotelCodes {
  generate(): string {
    return randomBytes(20).toString('hex');
  }
}
