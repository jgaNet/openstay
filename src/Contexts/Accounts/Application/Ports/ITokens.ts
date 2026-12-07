/**
 * What a token proves: the account it was issued to, and the session epoch the account was at when it was issued (ADR 68); and, for
 * a token of an acting session (ADR 124), the administrator acting as the account and the session's id. Whether the session is still
 * open is Accounts' to say at each request, not the token's.
 */
export interface TokenClaims {
  accountId: string;
  sessionEpoch: number;
  acting?: ActingClaims;
}

/** The administrator a token of an acting session names beside the account, its actor, and the session it was issued for. */
export interface ActingClaims {
  administratorId: string;
  sessionId: string;
}

/** What a signed-in person sends with each request: issued to an account, and read back to the account it names. */
export interface ITokens {
  issue(accountId: string, sessionEpoch: number): Promise<string>;
  /** A token for the account, as `issue` makes one, that also names the administrator acting as it and the session (ADR 124). */
  issueActing(accountId: string, sessionEpoch: number, acting: ActingClaims): Promise<string>;
  /** What the token proves, or null when it proves nothing. Whether it still does is the account's to say, not the token's. */
  verify(token: string): Promise<TokenClaims | null>;
}
