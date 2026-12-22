/**
 * Whether a host is a test account (ADR 212): a test host's listing is never paid by card, its host declares the booking paid
 * directly. Payments owns the question; Accounts keeps the mark, and the answer comes from an adapter over its read model.
 */
export interface ITestHosts {
  isTester(accountId: string): Promise<boolean>;
}
