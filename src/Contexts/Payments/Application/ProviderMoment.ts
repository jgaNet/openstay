/**
 * The moment the provider says a word happened: its webhook's `created`, in unix seconds (the provider's clock, not this server's).
 * A word that does not carry one is taken as heard now. The statement records its lines at this moment (docs/adr/0037-the-host-statement.md).
 */
export function providerMoment(created: unknown, heard: Date = new Date()): Date {
  return typeof created === 'number' && Number.isFinite(created) && created > 0 ? new Date(created * 1000) : heard;
}
