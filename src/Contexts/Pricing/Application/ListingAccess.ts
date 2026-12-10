import { Id } from '@Architecture/Domain';

import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { ListingAccess, ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';

import { ListingFacts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

/**
 * Who acts on a listing as `by`, from the facts Listings states for it. A change to several listings is the host's alone: a
 * manager of the organisation a listing is in sets its prices through the listing's own route (`hostOnly`).
 */
export function accessOf(
  facts: ListingFacts,
  by: Id,
  { hostOnly = false }: { hostOnly?: boolean } = {},
): ListingAccess {
  return {
    hostId: new Id(facts.hostId),
    by: { id: by, managesOrganisation: !hostOnly && facts.managesOrganisation },
    archived: facts.archived,
    free: facts.free,
  };
}

/** The prices of the listing as they stand, or the unset prices when none have been set yet. */
export async function pricesOf(prices: IListingPricesRepository, listingId: string): Promise<ListingPrices> {
  return (await prices.findByListing(listingId)) ?? ListingPrices.create({ listingId });
}
