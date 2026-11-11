/** What a token proves: the account it was issued to, and the session epoch the account was at when it was issued (ADR 68). */
export interface TokenClaims {
  accountId: string;
  sessionEpoch: number;
}

/** What a signed-in person sends with each request: issued to an account, and read back to the account it names. */
export interface ITokens {
  issue(accountId: string, sessionEpoch: number): Promise<string>;
  /** What the token proves, or null when it proves nothing. Whether it still does is the account's to say, not the token's. */
  verify(token: string): Promise<TokenClaims | null>;
}
