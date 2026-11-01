import { createHmac, timingSafeEqual } from 'node:crypto';

import { ISessionTokens } from '@Contexts/Accounts/Application/Ports/ISessionTokens';

/**
 * A token is the account id and an HMAC over it, under a key the database keeps: a token proves its
 * account for as long as the key is the same, which is why it outlives a restart.
 */
export class SignedSessionTokens implements ISessionTokens {
  constructor(private key: string) {}

  issue(accountId: string): string {
    const body = Buffer.from(accountId).toString('base64url');
    return `${body}.${this.sign(body)}`;
  }

  verify(token: string): string | undefined {
    const [body, signature, ...rest] = token.split('.');
    if (!body || !signature || rest.length > 0) return undefined;

    const expected = Buffer.from(this.sign(body));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;

    return Buffer.from(body, 'base64url').toString();
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }
}
