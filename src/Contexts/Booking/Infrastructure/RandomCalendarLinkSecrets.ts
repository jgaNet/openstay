import { randomBytes } from 'node:crypto';

import { ICalendarLinkSecrets } from '@Contexts/Booking/Application/Ports/ICalendarLinkSecrets';

/** Forty lowercase hexadecimal digits from the operating system's random source: letters and digits, 160 bits of secret. */
export class RandomCalendarLinkSecrets implements ICalendarLinkSecrets {
  generate(): string {
    return randomBytes(20).toString('hex');
  }
}
