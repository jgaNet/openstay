import { randomBytes } from 'node:crypto';

import { ITwoFactorSecrets } from '@Contexts/Accounts/Application/Ports/ITwoFactorSecrets';
import { RECOVERY_CODE_COUNT } from '@Contexts/Accounts/Domain/Account/TwoFactor';

import { base32Encode } from './Base32';

/**
 * A secret of 160 bits and ten recovery codes of 50 bits each, from the operating system's randomness, in base32 (request 77).
 * The aggregate checks their shape; a collision among the codes is refused there, which is as unlikely as it is safe.
 */
export class RandomTwoFactorSecrets implements ITwoFactorSecrets {
  secret(): string {
    return base32Encode(randomBytes(20));
  }

  recoveryCodes(): string[] {
    return Array.from({ length: RECOVERY_CODE_COUNT }, () => base32Encode(randomBytes(7)).slice(0, 10));
  }
}
