import { createHmac, timingSafeEqual } from 'node:crypto';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';

/**
 * A token is `<account id>.<HMAC of the id>`, signed with a key only the application holds. It
 * needs no table: any token this key signed proves the account it names, after a restart too.
 * It does not expire, and a revoked account keeps its token: both are for a later feature.
 */
export class HmacTokens implements ITokens {
  constructor(private readonly key: string) {}

  issue(accountId: string): string {
    return `${accountId}.${this.sign(accountId)}`;
  }

  verify(token: string): string | null {
    const dot = token.lastIndexOf('.');
    if (dot <= 0) return null;

    const accountId = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1));
    const expected = Buffer.from(this.sign(accountId));
    return given.length === expected.length && timingSafeEqual(given, expected) ? accountId : null;
  }

  private sign(accountId: string): string {
    return createHmac('sha256', this.key).update(accountId).digest('base64url');
  }
}
