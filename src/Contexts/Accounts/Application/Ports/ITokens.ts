/**
 * What a signed-in person proves themselves with: a token issued for an account, and the
 * account a token was issued for — null for a token that proves nothing (forged, expired, malformed).
 */
export interface ITokens {
  issue(accountId: string): string;
  accountOf(token: string): string | null;
}
