/**
 * The authorization server's own record of a person's consent to a client (ADR 104): when the person revokes an access on
 * OpenStay, the provider is asked to forget the grant too, so that the client is not handed a new token. Best effort: OpenStay's
 * own fact is what refuses the client, and a provider that fails, or is not configured, changes nothing of it.
 */
export interface IProviderGrants {
  /** Deletes the grants `subject` (the provider's user id) gave `clientId` at `issuer`; nothing when there is none to delete. */
  revoke(issuer: string, subject: string, clientId: string): Promise<void>;
  /**
   * Deletes the grants the account gave `clientId` at OpenStay's own authorization server (ADR 136), whose subject is the
   * account's id, with the refresh tokens they hold; absent where OpenStay is no authorization server.
   */
  forgetAccount?(accountId: string, clientId: string): Promise<void>;
}
