/**
 * The address a notice for an account is sent to, asked at the moment it is sent: an account that changed its email is written
 * to at the new one. Accounts keeps the address and owns the fact; this is Notifications' own question, answered by an adapter
 * over Accounts' read model. An account Accounts does not know, or one closed without its email (ADR 52), has none.
 */
export interface IRecipientAddresses {
  addressOf(accountId: string): Promise<string | null>;
}
