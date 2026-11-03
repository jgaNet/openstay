/** What a signed-in person sends with each request: issued to an account, and read back to the account it names. */
export interface ITokens {
  issue(accountId: string): Promise<string>;
  /** The account the token was issued to, or null when it proves nothing. */
  verify(token: string): Promise<string | null>;
}
