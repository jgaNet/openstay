/** An organisation as its owner reads it: its name, its owner and the listings it holds. */
export interface OrganisationView {
  id: string;
  name: string;
  ownerId: string;
  /** The listings the organisation holds, in the order they were moved into it. */
  listingIds: string[];
}
