import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingDetailView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { canBeSeenBy, readsItsPointExactly } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPricing } from '@Contexts/Listings/Application/Ports/IListingPricing';
import { IListingRatings, ListingRatingView } from '@Contexts/Listings/Application/Ports/IListingRatings';
import { HostTrader, IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { withPricing } from '@Contexts/Listings/Application/ListingPricingView';
import { CityTouristTaxRead, ICityTouristTaxes } from '@Contexts/Listings/Application/Ports/ICityTouristTaxes';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { digestOfListing } from '@Contexts/Listings/Domain/Listing/ListingDigest';

/**
 * A listing as anyone may read it when it is published, and as its host and the members of its organisation may read it in
 * any other state. To anyone else a listing that is not published does not exist, so the answer is the same as for an id
 * that is not there. Membership is read from Collaborators when the query runs (ADR 27). The discounts and the extra guest fee
 * it shows are Pricing's, asked through the port (ADR 45). Its rating is Reviews' published reviews as of the day asked, `null`
 * when it has none (ADR 61). The trader information it shows is its host's, asked through the port `IHosts` as it is now: `null` while
 * the host is private (request 78, ADR 80). Its title and description are in the language the reader's `Accept-Language` matches
 * best, the default when none does (request 85). The tourist tax rule its city has is Regulations', asked through the port `ICityTouristTaxes`, and
 * shown as `cityTouristTax`, `null` while the city has none (feature 91, ADR 90). Its `digest` binds an approval of its publication
 * to its terms as they are now (ADR 100). Its point is the one anyone reads, a home's moved by at most a hundred metres, except to its
 * host and to the members of its organisation, who read it exactly (ADR 115). It is an `example` when its host's account is a demo
 * account, asked through the port `IHosts` as it is now: shown, and quoted, held or booked by nobody (Booking refuses it).
 */
export class GetListingQueryHandler extends QueryHandler<
  IListingQueries,
  { listingId: string; acceptLanguage?: string | null },
  IResult<
    ListingDetailView & {
      rating: ListingRatingView | null;
      trader: HostTrader | null;
      cityTouristTax: CityTouristTaxRead | null;
      example: boolean;
      digest: string;
    }
  >
> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
    private readonly pricing: IListingPricing,
    private readonly ratings: IListingRatings,
    private readonly hosts: IHosts,
    private readonly cityTouristTaxes: ICityTouristTaxes,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { listingId, acceptLanguage = null }: { listingId: string; acceptLanguage?: string | null },
    context: ExecutionContext,
  ): Promise<
    IResult<
      ListingDetailView & {
        rating: ListingRatingView | null;
        trader: HostTrader | null;
        cityTouristTax: CityTouristTaxRead | null;
        example: boolean;
        digest: string;
      }
    >
  > {
    const read = await this.queries.findView(listingId, acceptLanguage);
    if (!read) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const callerId = context.auth.subjectId;
    const memberOfItsOrganisation =
      callerId !== undefined &&
      read.organisationId !== null &&
      (await this.collaborators.permissionIn(callerId, read.organisationId)) !== null;

    if (!canBeSeenBy(read, callerId, memberOfItsOrganisation)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }
    // A test host's listing exists for test accounts only, and for its own host's side (ADR 212).
    if (
      callerId !== read.hostId &&
      !memberOfItsOrganisation &&
      (await this.hosts.isTester(read.hostId)) &&
      !(callerId !== undefined && (await this.hosts.isTester(callerId)))
    ) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }
    const listing = readsItsPointExactly(read, callerId, memberOfItsOrganisation)
      ? ((await this.queries.findView(listingId, acceptLanguage, 'host')) ?? read)
      : read;
    const today = dayOf(this.clock());
    const rating = (await this.ratings.findRatings([listing.id], today)).get(listing.id) ?? null;
    const trader = await this.hosts.traderOf(listing.hostId);
    const example = await this.hosts.isDemo(listing.hostId);
    const cityTouristTax = await this.cityTouristTaxes.ruleOn(listing.city, today);
    return Result.ok({
      ...withPricing(listing, await this.pricing.findTerms([listing.id])),
      rating,
      trader,
      cityTouristTax,
      example,
      digest: digestOfListing(listing),
    });
  }
}
