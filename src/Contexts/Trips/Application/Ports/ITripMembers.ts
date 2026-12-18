/** The names a trip shows its members by, as Trips asks Accounts for them (ADR 179): a first name and an initial, or nothing. */
export interface ITripMembers {
  namesOf(accountIds: string[]): Promise<Map<string, string>>;
}
