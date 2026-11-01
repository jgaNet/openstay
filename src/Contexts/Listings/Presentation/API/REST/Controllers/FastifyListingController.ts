import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotFoundException } from '@Architecture/Domain';

import { ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';
import { DeclareTouristTaxCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandEvent';
import { SetDiscountsCommandEvent } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';
import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { ClearSeasonalPricesCommandEvent } from '@Contexts/Listings/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandEvent';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';
import { GetNightlyPricesQueryHandler } from '@Contexts/Listings/Application/Queries/GetNightlyPrices/GetNightlyPricesQueryHandler';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';
import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';
import { GetMyFavouritesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyFavourites/GetMyFavouritesQueryHandler';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';

type IdParams = { Params: { id: string } };

/**
 * The listings' HTTP face: every change is a command answered 202 with its operation id, and reading a listing
 * or one's own listings is a query answered at once.
 */
export class FastifyListingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async draft(req: FastifyRequest<{ Body: ListingFields }>, reply: FastifyReply) {
    return this.accept(reply, DraftListingCommandEvent.set(req.body), req);
  }

  async describe(req: FastifyRequest<IdParams & { Body: ListingFields }>, reply: FastifyReply) {
    return this.accept(reply, DescribeListingCommandEvent.set({ listingId: req.params.id, ...req.body }), req);
  }

  async publish(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, PublishListingCommandEvent.set({ listingId: req.params.id }), req);
  }

  async suspend(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, SuspendListingCommandEvent.set({ listingId: req.params.id }), req);
  }

  async setStayLimits(
    req: FastifyRequest<IdParams & { Body: { minNights: number; maxNights: number } }>,
    reply: FastifyReply,
  ) {
    const { minNights, maxNights } = req.body;
    return this.accept(reply, SetStayLimitsCommandEvent.set({ listingId: req.params.id, minNights, maxNights }), req);
  }

  async locate(req: FastifyRequest<IdParams & { Body: { latitude: number; longitude: number } }>, reply: FastifyReply) {
    const { latitude, longitude } = req.body;
    return this.accept(reply, LocateListingCommandEvent.set({ listingId: req.params.id, latitude, longitude }), req);
  }

  async moveToOrganisation(req: FastifyRequest<IdParams & { Body: { organisationId: string } }>, reply: FastifyReply) {
    const { organisationId } = req.body;
    return this.accept(
      reply,
      MoveListingToOrganisationCommandEvent.set({ listingId: req.params.id, organisationId }),
      req,
    );
  }

  async setSeasonalPrice(
    req: FastifyRequest<IdParams & { Body: { from: string; to: string; nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    const { from, to, nightlyPrice } = req.body;
    return this.accept(
      reply,
      SetSeasonalPriceCommandEvent.set({ listingId: req.params.id, from, to, nightlyPrice }),
      req,
    );
  }

  async setSeasonalPriceInListings(
    req: FastifyRequest<{ Body: { listingIds: string[]; from: string; to: string; nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    const { listingIds, from, to, nightlyPrice } = req.body;
    return this.accept(reply, SetSeasonalPriceInListingsCommandEvent.set({ listingIds, from, to, nightlyPrice }), req);
  }

  async clearSeasonalPrices(
    req: FastifyRequest<IdParams & { Body: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    const { from, to } = req.body;
    return this.accept(reply, ClearSeasonalPricesCommandEvent.set({ listingId: req.params.id, from, to }), req);
  }

  async prices(req: FastifyRequest<IdParams & { Querystring: { from: string; to: string } }>, reply: FastifyReply) {
    const { from, to } = req.query;
    const result = await this.#module
      .getQuery(GetNightlyPricesQueryHandler)
      .handle({ listingId: req.params.id, from, to }, req.executionContext);

    if (result.isFailure()) {
      const code = result.error instanceof NotFoundException ? 404 : 400;
      return reply.code(code).send({ message: result.error.message });
    }
    return result.data;
  }

  async setBookingMode(req: FastifyRequest<IdParams & { Body: { mode: string } }>, reply: FastifyReply) {
    return this.accept(reply, SetBookingModeCommandEvent.set({ listingId: req.params.id, mode: req.body.mode }), req);
  }

  async declareTouristTax(req: FastifyRequest<IdParams & { Body: { perGuestPerNight: number } }>, reply: FastifyReply) {
    const { perGuestPerNight } = req.body;
    return this.accept(reply, DeclareTouristTaxCommandEvent.set({ listingId: req.params.id, perGuestPerNight }), req);
  }

  async setDiscounts(
    req: FastifyRequest<IdParams & { Body: { weeklyPercent: number; monthlyPercent: number } }>,
    reply: FastifyReply,
  ) {
    const { weeklyPercent, monthlyPercent } = req.body;
    return this.accept(
      reply,
      SetDiscountsCommandEvent.set({ listingId: req.params.id, weeklyPercent, monthlyPercent }),
      req,
    );
  }

  async setBookingWindow(
    req: FastifyRequest<IdParams & { Body: { minNoticeDays: number; maxAdvanceDays: number } }>,
    reply: FastifyReply,
  ) {
    const { minNoticeDays, maxAdvanceDays } = req.body;
    return this.accept(
      reply,
      SetBookingWindowCommandEvent.set({ listingId: req.params.id, minNoticeDays, maxAdvanceDays }),
      req,
    );
  }

  async setArrivalDays(
    req: FastifyRequest<IdParams & { Body: { checkInDays: string[]; checkOutDays: string[] } }>,
    reply: FastifyReply,
  ) {
    const { checkInDays, checkOutDays } = req.body;
    return this.accept(
      reply,
      SetArrivalDaysCommandEvent.set({ listingId: req.params.id, checkInDays, checkOutDays }),
      req,
    );
  }

  async declareAmenities(req: FastifyRequest<IdParams & { Body: { amenities: string[] } }>, reply: FastifyReply) {
    return this.accept(
      reply,
      DeclareAmenitiesCommandEvent.set({ listingId: req.params.id, amenities: req.body.amenities }),
      req,
    );
  }

  async declareHouseRules(
    req: FastifyRequest<
      IdParams & {
        Body: { pets: boolean; smoking: boolean; events: boolean; checkInFrom: string; checkOutBefore: string };
      }
    >,
    reply: FastifyReply,
  ) {
    const { pets, smoking, events, checkInFrom, checkOutBefore } = req.body;
    return this.accept(
      reply,
      DeclareHouseRulesCommandEvent.set({
        listingId: req.params.id,
        pets,
        smoking,
        events,
        checkInFrom,
        checkOutBefore,
      }),
      req,
    );
  }

  async favourite(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, FavouriteListingCommandEvent.set({ listingId: req.params.id }), req);
  }

  async unfavourite(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, UnfavouriteListingCommandEvent.set({ listingId: req.params.id }), req);
  }

  async favourites(req: FastifyRequest, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module.getQuery(GetMyFavouritesQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }

  async archive(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, ArchiveListingCommandEvent.set({ listingId: req.params.id }), req);
  }

  async get(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetListingQueryHandler).handle(req.params.id, req.executionContext);

    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  async mine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.executionContext.auth.subjectId) {
      return reply.code(401).send({ message: 'Authentication required' });
    }

    const result = await this.#module.getQuery(GetMyListingsQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
