/**
 * Whether the caller confirmed who they are with their current password, before their bank details change (ADR 156): a session
 * someone else holds must not be enough to send travellers' money elsewhere. Payments owns the question; Accounts keeps the password,
 * and an adapter answers from it. A wrong password counts against the account's sign-in attempts, so that this is no way around them.
 */
export interface IPasswordConfirmations {
  confirms(accountId: string, password: unknown): Promise<boolean>;
}
