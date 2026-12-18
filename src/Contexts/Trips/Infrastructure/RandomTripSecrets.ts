import { randomBytes } from 'node:crypto';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';

/** A trip's link secrets: 20 random bytes, in hex. */
export class RandomTripSecrets implements ITripSecrets {
  generate(): string {
    return randomBytes(20).toString('hex');
  }
}
