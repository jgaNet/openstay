import { createHmac, timingSafeEqual } from 'node:crypto';

import { ITokenIssuer } from '@Contexts/Accounts/Application/Ports/ITokenIssuer';

/**
 * A token is `<claims>.<signature>`: the claims are the account's id, base64url, and the signature
 * an HMAC-SHA256 of them under the secret. Nothing is stored per token, so signing in records
 * nothing; the secret is read once, at the first token.
 */
export class HmacTokenIssuer implements ITokenIssuer {
  #key?: string;

  constructor(private readonly secret: () => string) {}

  issue(accountId: string): string {
    const claims = Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url');
    return `${claims}.${this.sign(claims)}`;
  }

  verify(token: string): string | undefined {
    const parts = token.split('.');
    if (parts.length !== 2) return undefined;

    const [claims, signature] = parts;
    const expected = Buffer.from(this.sign(claims));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;

    try {
      const decoded = JSON.parse(Buffer.from(claims, 'base64url').toString('utf8')) as { sub?: unknown };
      return typeof decoded.sub === 'string' ? decoded.sub : undefined;
    } catch {
      return undefined;
    }
  }

  private sign(claims: string): string {
    this.#key ??= this.secret();
    return createHmac('sha256', this.#key).update(claims).digest('base64url');
  }
}
