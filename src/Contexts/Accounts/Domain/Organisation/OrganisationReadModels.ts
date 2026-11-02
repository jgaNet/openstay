/** An organisation as a screen reads it: its name and its owner. */
export interface OrganisationRecord {
  id: string;
  name: string;
  ownerId: string;
}

/** An organisation as its owner reads it: its record, and the listings it holds, in the order they were created. */
export interface OrganisationView extends OrganisationRecord {
  listingIds: string[];
}
