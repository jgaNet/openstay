/**
 * Who owns an organisation: a read-model port, answered from committed rows. Listings asks it through its own
 * Collaborators port (docs/adr/0024-organisations-and-the-listings-they-hold.md).
 */
export interface IOrganisationOwners {
  /** The owner of the organisation with this id, or undefined when there is none. */
  ownerOf(organisationId: string): Promise<string | undefined>;
}
