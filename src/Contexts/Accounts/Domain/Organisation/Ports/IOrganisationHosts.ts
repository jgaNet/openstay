/**
 * Whether an account may create an organisation, a fact Accounts owns: only a host creates one. The adapter over the
 * accounts' roles sits in Infrastructure, so the organisation's domain never imports the account's.
 */
export interface IOrganisationHosts {
  isHost(accountId: string): Promise<boolean>;
}
