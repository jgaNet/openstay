/**
 * Who answers for an organisation's establishments: its owner and its managers, told when a booking could not be told to the channel
 * manager (ADR 183). Accounts decides who they are; this is Notifications' own question, answered by an adapter over Accounts' read model.
 */
export interface IOrganisationManagers {
  /** The ids of the organisation's owner and managers, the owner first; none when Accounts knows no such organisation. */
  idsOf(organisationId: string): Promise<string[]>;
}
