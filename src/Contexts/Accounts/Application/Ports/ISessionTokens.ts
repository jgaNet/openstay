/**
 * Issues the token a signed-in person sends with each request, and says which account a token proves.
 * A token is a signature over the account id, not a stored session: signing in records nothing.
 */
export interface ISessionTokens {
  issue(accountId: string): Promise<string>;
  /** The account the token proves, or `undefined` when it proves nothing. */
  verify(token: string): Promise<string | undefined>;
}
