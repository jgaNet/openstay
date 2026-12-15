/**
 * Who Akoste's administrators are, asked when an account writes to the team: each of them is told (ADR 153). Accounts decides who
 * they are, from ADMIN_EMAILS (ADR 41); this is Notifications' own question, answered by an adapter over Accounts' read model.
 */
export interface IAdministrators {
  /** The ids of the administrators' open accounts. */
  ids(): Promise<string[]>;
}
