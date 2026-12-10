/**
 * What hosts said of a traveller's stays, in Accounts' words (ADR 145): for each stay whose host gave an appreciation and whose
 * reviews are published on `today`, the appreciation. Accounts owns the question; Reviews answers it from its read model.
 */
export interface IStayAppreciations {
  /** The appreciation of each of the traveller's stays that has a published one, by booking id. */
  appreciationsOf(travellerId: string, today: string): Promise<Map<string, string>>;
}
