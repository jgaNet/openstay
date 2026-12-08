import { randomBytes } from 'node:crypto';

import { IPhotoUploadSecrets } from '@Contexts/Listings/Application/Ports/IPhotoUploadSecrets';

/** 160 random bits, as 40 hexadecimal digits: an upload link nobody guesses (ADR 130). */
export class RandomPhotoUploadSecrets implements IPhotoUploadSecrets {
  generate(): string {
    return randomBytes(20).toString('hex');
  }
}
