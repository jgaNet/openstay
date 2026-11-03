import { createHmac, timingSafeEqual } from 'node:crypto';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';

/**
 * A token is `<account id>.<HMAC of the id>`, signed with a key only the application holds. It
 * needs no table: any token this key signed proves the account it names, after a restart too.
 * It does not expire, and a revoked account keeps its token: both are for a later feature.
 *
 * The key is read from `key` on first use and kept: the database keeps it, so it is made once and the same ever after.
 */
export class HmacTokens implements ITokens {
  private keyOnce?: Promise<string>;

  constructor(private readonly key: () => Promise<string>) {}

  async issue(accountId: string): Promise<string> {
    return `${accountId}.${await this.sign(accountId)}`;
  }

  async verify(token: string): Promise<string | null> {
    const dot = token.lastIndexOf('.');
    if (dot <= 0) return null;

    const accountId = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1));
    const expected = Buffer.from(await this.sign(accountId));
    return given.length === expected.length && timingSafeEqual(given, expected) ? accountId : null;
  }

  private async sign(accountId: string): Promise<string> {
    // The promise is memoised, not the value: two first calls at once share the one read of the key.
    this.keyOnce ??= this.key();
    return createHmac('sha256', await this.keyOnce)
      .update(accountId)
      .digest('base64url');
  }
}
