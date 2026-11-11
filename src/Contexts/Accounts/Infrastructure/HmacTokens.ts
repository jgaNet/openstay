import { createHmac, timingSafeEqual } from 'node:crypto';

import { ITokens, TokenClaims } from '@Contexts/Accounts/Application/Ports/ITokens';

/**
 * A token is `<account id>.<session epoch>.<HMAC of the id and the epoch>`, signed with a key only the application holds. It
 * needs no table: any token this key signed proves the account and the epoch it names, after a restart too. It does not
 * expire. Whether it still stands is read from the account: a suspension or a reinstatement moves the epoch on, and the
 * account refuses every token at an epoch it has left (request 66, ADR 68).
 *
 * The key is read from `key` on first use and kept: the database keeps it, so it is made once and the same ever after.
 */
export class HmacTokens implements ITokens {
  private keyOnce?: Promise<string>;

  constructor(private readonly key: () => Promise<string>) {}

  async issue(accountId: string, sessionEpoch: number): Promise<string> {
    const body = `${accountId}.${sessionEpoch}`;
    return `${body}.${await this.sign(body)}`;
  }

  async verify(token: string): Promise<TokenClaims | null> {
    const last = token.lastIndexOf('.');
    if (last <= 0) return null;

    const body = token.slice(0, last);
    const dot = body.lastIndexOf('.');
    if (dot <= 0) return null;

    const epoch = body.slice(dot + 1);
    if (!/^\d+$/.test(epoch)) return null;

    const given = Buffer.from(token.slice(last + 1));
    const expected = Buffer.from(await this.sign(body));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

    return { accountId: body.slice(0, dot), sessionEpoch: Number(epoch) };
  }

  private async sign(body: string): Promise<string> {
    // The promise is memoised, not the value: two first calls at once share the one read of the key.
    this.keyOnce ??= this.key();
    return createHmac('sha256', await this.keyOnce)
      .update(body)
      .digest('base64url');
  }
}
