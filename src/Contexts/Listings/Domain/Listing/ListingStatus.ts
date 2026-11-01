/**
 * Where a listing is in its life. A draft, a suspended or an archived listing is seen by its host only; a
 * published one by anyone, and bookable. An archived listing changes no more.
 */
export enum ListingStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
  SUSPENDED = 'suspended',
  ARCHIVED = 'archived',
}

export function isListingStatus(value: string): value is ListingStatus {
  return Object.values(ListingStatus).includes(value as ListingStatus);
}
