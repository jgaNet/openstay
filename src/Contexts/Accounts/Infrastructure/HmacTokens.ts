import { createHmac, timingSafeEqual } from 'node:crypto';

import { ActingClaims, ITokens, TokenClaims } from '@Contexts/Accounts/Application/Ports/ITokens';

/** A token is refused thirty days after it was issued (ADR 155): the person signs in again. */
export const TOKEN_LIFETIME_SECONDS = 30 * 24 * 60 * 60;

/** ACCOUNT_TOKEN_KEY as it is used: 32 bytes or more, in hexadecimal; anything else stops the application as it starts (ADR 155). */
export function tokenKeyOf(value: string): string {
  const key = value.trim();
  if (!/^(?:[0-9a-fA-F]{2}){32,}$/.test(key)) {
    throw new Error(
      'ACCOUNT_TOKEN_KEY is 64 hexadecimal characters or more (32 bytes); generate one with: openssl rand -hex 32',
    );
  }
  return key;
}

/**
 * A token is `<account id>.<session epoch>.<issued at>.<HMAC of the three>`, signed with a key only the application holds; `issued at`
 * is the second it was issued at, on the machine's clock (as a two-factor code's step is: CLOCK_OFFSET_DAYS moves the business's
 * now, not the life of a session). It needs no table: any token this key signed proves the account and the epoch
 * it names, after a restart too, for thirty days from when it was issued (ADR 155). Whether it still stands is read from the account:
 * a suspension, a reinstatement, a new password, a new email, two-factor sign-in turned on or off, a closing, or every session ended
 * at the person's word moves the epoch on, and the account refuses every token at an epoch it has left (request 66, ADR 68, ADR 155).
 *
 * A token of an acting session (ADR 125) is `<account id>.<session epoch>.<issued at>.<administrator id>.<session id>.<HMAC of the
 * five>`: the account's token, naming its actor and the session beside it. The ids hold no dot, so the number of parts says which it
 * is. A token issued before the issue time was signed into it (two or four parts) is refused: its holder signs in again.
 *
 * The key is read from `key` on first use and kept: ACCOUNT_TOKEN_KEY when it is set, else the database keeps one, made once.
 */
export class HmacTokens implements ITokens {
  private keyOnce?: Promise<string>;

  constructor(
    private readonly key: () => Promise<string>,
    private readonly clock: () => Date,
  ) {}

  async issue(accountId: string, sessionEpoch: number): Promise<string> {
    const body = `${accountId}.${sessionEpoch}.${this.now()}`;
    return `${body}.${await this.sign(body)}`;
  }

  async issueActing(accountId: string, sessionEpoch: number, acting: ActingClaims): Promise<string> {
    const body = `${accountId}.${sessionEpoch}.${this.now()}.${acting.administratorId}.${acting.sessionId}`;
    return `${body}.${await this.sign(body)}`;
  }

  async verify(token: string): Promise<TokenClaims | null> {
    const last = token.lastIndexOf('.');
    if (last <= 0) return null;

    const body = token.slice(0, last);
    const parts = body.split('.');
    if (parts.length !== 3 && parts.length !== 5) return null;
    if (parts.some(part => part === '')) return null;

    const [accountId, epoch, issuedAt, administratorId, sessionId] = parts;
    if (!/^\d+$/.test(epoch) || !/^\d+$/.test(issuedAt)) return null;

    const given = Buffer.from(token.slice(last + 1));
    const expected = Buffer.from(await this.sign(body));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

    const age = this.now() - Number(issuedAt);
    if (age >= TOKEN_LIFETIME_SECONDS) return null;

    const claims: TokenClaims = { accountId, sessionEpoch: Number(epoch) };
    return parts.length === 5 ? { ...claims, acting: { administratorId, sessionId } } : claims;
  }

  /** The second it is, on the machine's clock the wiring passes. */
  private now(): number {
    return Math.floor(this.clock().getTime() / 1000);
  }

  private async sign(body: string): Promise<string> {
    // The promise is memoised, not the value: two first calls at once share the one read of the key.
    this.keyOnce ??= this.key();
    return createHmac('sha256', await this.keyOnce)
      .update(body)
      .digest('base64url');
  }
}
