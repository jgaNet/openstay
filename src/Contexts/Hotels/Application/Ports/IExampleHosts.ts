/**
 * Which hosts are examples (demo accounts): their units show what a hotel looks like on Port Ouvert and cannot be booked, so the index
 * of the establishments leaves them out (the indexable-pages storm, ADR 136). Hotels owns the question and keeps no copy; the answer
 * comes from an adapter over Accounts' read model, which keeps the mark an administrator gave.
 */
export interface IExampleHosts {
  /** The hosts among these ids that are examples, as a set. */
  exampleAmong(hostIds: string[]): Promise<Set<string>>;
}
