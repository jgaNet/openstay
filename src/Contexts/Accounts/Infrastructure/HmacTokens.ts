import { createHmac, timingSafeEqual } from 'node:crypto';

import { ActingClaims, ITokens, TokenClaims } from '@Contexts/Accounts/Application/Ports/ITokens';

/**
 * A token is `<account id>.<session epoch>.<HMAC of the id and the epoch>`, signed with a key only the application holds. It
 * needs no table: any token this key signed proves the account and the epoch it names, after a restart too. It does not
 * expire. Whether it still stands is read from the account: a suspension or a reinstatement moves the epoch on, and the
 * account refuses every token at an epoch it has left (request 66, ADR 68).
 *
 * A token of an acting session (ADR 125) is `<account id>.<session epoch>.<administrator id>.<session id>.<HMAC of the four>`: the
 * account's token, naming its actor and the session beside it. The ids hold no dot, so the number of parts says which it is.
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

  async issueActing(accountId: string, sessionEpoch: number, acting: ActingClaims): Promise<string> {
    const body = `${accountId}.${sessionEpoch}.${acting.administratorId}.${acting.sessionId}`;
    return `${body}.${await this.sign(body)}`;
  }

  async verify(token: string): Promise<TokenClaims | null> {
    const last = token.lastIndexOf('.');
    if (last <= 0) return null;

    const body = token.slice(0, last);
    const parts = body.split('.');
    if (parts.length !== 2 && parts.length !== 4) return null;
    if (parts.some(part => part === '')) return null;

    const [accountId, epoch, administratorId, sessionId] = parts;
    if (!/^\d+$/.test(epoch)) return null;

    const given = Buffer.from(token.slice(last + 1));
    const expected = Buffer.from(await this.sign(body));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

    const claims: TokenClaims = { accountId, sessionEpoch: Number(epoch) };
    return parts.length === 4 ? { ...claims, acting: { administratorId, sessionId } } : claims;
  }

  private async sign(body: string): Promise<string> {
    // The promise is memoised, not the value: two first calls at once share the one read of the key.
    this.keyOnce ??= this.key();
    return createHmac('sha256', await this.keyOnce)
      .update(body)
      .digest('base64url');
  }
}
