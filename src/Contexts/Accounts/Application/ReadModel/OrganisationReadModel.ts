/** An organisation as its owner reads it: its name, its owner and the listings it holds, in the order they were moved in. */
export interface OrganisationReadModel {
  id: string;
  name: string;
  ownerId: string;
  listingIds: string[];
  createdAt: string;
}
