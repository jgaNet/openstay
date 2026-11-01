/**
 * Issues the token a signed-in person sends with each request, and says which account a token was
 * issued to. A token is not stored: signing in records nothing.
 */
export interface ITokenIssuer {
  issue(accountId: string): string;
  /** The account the token was issued to, or undefined when the token proves nothing. */
  verify(token: string): string | undefined;
}
