import { randomBytes } from 'node:crypto';

import { IPassportPhotoUploadSecrets } from '@Contexts/Accounts/Application/Ports/IPassportPhotoUploadSecrets';

/** 160 random bits, as 40 hexadecimal digits: an upload link nobody guesses. */
export class RandomPassportPhotoUploadSecrets implements IPassportPhotoUploadSecrets {
  generate(): string {
    return randomBytes(20).toString('hex');
  }
}
