import { randomInt } from 'node:crypto';

import { IEmailVerificationCodes } from '@Contexts/Accounts/Application/Ports/IEmailVerificationCodes';

/** Six digits from the operating system's randomness, leading zeros kept (request 76). */
export class RandomEmailVerificationCodes implements IEmailVerificationCodes {
  propose(): string {
    return String(randomInt(1_000_000)).padStart(6, '0');
  }
}
