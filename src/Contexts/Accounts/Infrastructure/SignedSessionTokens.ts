import { createHmac, timingSafeEqual } from 'node:crypto';

import { ISessionTokens } from '@Contexts/Accounts/Application/Ports/ISessionTokens';

/**
 * A token is the account id and an HMAC over it, under a key the database keeps: a token proves its
 * account for as long as the key is the same, which is why it outlives a restart.
 */
export class SignedSessionTokens implements ISessionTokens {
  #key: Promise<string> | undefined;

  /** The key is resolved on first use, and kept: the database that holds it is reached asynchronously. */
  constructor(private resolveKey: () => Promise<string>) {}

  async issue(accountId: string): Promise<string> {
    const body = Buffer.from(accountId).toString('base64url');
    return `${body}.${await this.sign(body)}`;
  }

  async verify(token: string): Promise<string | undefined> {
    const [body, signature, ...rest] = token.split('.');
    if (!body || !signature || rest.length > 0) return undefined;

    const expected = Buffer.from(await this.sign(body));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;

    return Buffer.from(body, 'base64url').toString();
  }

  private async sign(body: string): Promise<string> {
    return createHmac('sha256', await this.key())
      .update(body)
      .digest('base64url');
  }

  private key(): Promise<string> {
    this.#key ??= this.resolveKey().catch(error => {
      this.#key = undefined;
      throw error;
    });
    return this.#key;
  }
}
