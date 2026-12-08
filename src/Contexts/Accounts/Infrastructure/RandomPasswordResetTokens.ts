import { randomBytes } from 'node:crypto';

import { IPasswordResetTokens } from '@Contexts/Accounts/Application/Ports/IPasswordResetTokens';

/** 32 bytes from the operating system's randomness, in base64url: 43 characters (ADR 128). */
export class RandomPasswordResetTokens implements IPasswordResetTokens {
  propose(): string {
    return randomBytes(32).toString('base64url');
  }
}
