/** What an organisation is when it is stored: its fields as plain values, and the version it was read at. */
export interface OrganisationSnapshot {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  /** The listings this organisation holds, in the order they were attached. */
  listingIds: string[];
  version: number;
}
