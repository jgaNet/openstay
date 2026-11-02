import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DeclareTouristTaxCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandEvent';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';
import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { ClearSeasonalPricesCommandEvent } from '@Contexts/Listings/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandEvent';
import { SetDiscountsCommandEvent } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';
import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';
import { GetNightlyPricesQueryHandler } from '@Contexts/Listings/Application/Queries/GetNightlyPrices/GetNightlyPricesQueryHandler';

type ListingBody = {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
};

export class FastifyListingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the new listing's id is the operation's result. A caller nobody signed in is a 401. */
  async draft(req: FastifyRequest<{ Body: ListingBody }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      DraftListingCommandEvent.set(req.body),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async describe(req: FastifyRequest<{ Params: { id: string }; Body: ListingBody }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      DescribeListingCommandEvent.set({ ...req.body, listingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the place is checked by the domain when the operation runs; a latitude or a longitude out of range is its error. */
  async locate(
    req: FastifyRequest<{ Params: { id: string }; Body: { latitude: number; longitude: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      LocateListingCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the shortest and the longest stay, in nights, are checked by the domain when the operation runs. */
  async setStayLimits(
    req: FastifyRequest<{ Params: { id: string }; Body: { minNights: number; maxNights: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetStayLimitsCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the range and the price are checked by the domain when the operation runs; a range or a price it does not hold is its error. */
  async setSeasonalPrice(
    req: FastifyRequest<{ Params: { id: string }; Body: { from: string; to: string; nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetSeasonalPriceCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: every listing named takes the season, or none does; a listing the caller does not own is the operation's error. */
  async setSeasonalPrices(
    req: FastifyRequest<{ Body: { listingIds: string[]; from: string; to: string; nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetSeasonalPriceInListingsCommandEvent.set({ ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: each day count is checked by the domain when the operation runs; a window it does not hold is its error. */
  async setBookingWindow(
    req: FastifyRequest<{ Params: { id: string }; Body: { minNoticeDays: number; maxAdvanceDays: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetBookingWindowCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: each day is checked by the domain when the operation runs; a list it does not hold is its error. */
  async setArrivalDays(
    req: FastifyRequest<{ Params: { id: string }; Body: { checkInDays: string[]; checkOutDays: string[] } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetArrivalDaysCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: each discount is checked by the domain when the operation runs; a percentage it does not hold is its error. */
  async setDiscounts(
    req: FastifyRequest<{ Params: { id: string }; Body: { weeklyPercent: number; monthlyPercent: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetDiscountsCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the range is checked by the domain when the operation runs; a range it does not hold is its error. */
  async clearSeasonalPrices(
    req: FastifyRequest<{ Params: { id: string }; Body: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      ClearSeasonalPricesCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** A listing the caller may not see answers 404, the same as one that is not there; a range it does not hold is a 400 that names the rule. */
  async nightlyPrices(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    const result = await this.#module
      .getQuery(GetNightlyPricesQueryHandler)
      .handle({ listingId: req.params.id, from: req.query.from, to: req.query.to }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }

  /** Accepted at once: the amenities are checked by the domain when the operation runs; a name it does not hold is its error. */
  async declareAmenities(
    req: FastifyRequest<{ Params: { id: string }; Body: { amenities: string[] } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      DeclareAmenitiesCommandEvent.set({ listingId: req.params.id, amenities: req.body.amenities }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the times and the flags are checked by the domain when the operation runs; a value it does not hold is its error. */
  async declareHouseRules(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { pets: boolean; smoking: boolean; events: boolean; checkInFrom: string; checkOutBefore: string };
    }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      DeclareHouseRulesCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the mode is checked by the domain when the operation runs; a mode it does not hold is its error. */
  async setBookingMode(req: FastifyRequest<{ Params: { id: string }; Body: { mode: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SetBookingModeCommandEvent.set({ listingId: req.params.id, mode: req.body.mode }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: the tax is checked by the domain when the operation runs, and a caller who is not the host is its error. */
  async declareTouristTax(
    req: FastifyRequest<{ Params: { id: string }; Body: { perGuestPerNight: number } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      DeclareTouristTaxCommandEvent.set({ listingId: req.params.id, ...req.body }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async publish(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      PublishListingCommandEvent.set({ listingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async suspend(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      SuspendListingCommandEvent.set({ listingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async archive(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      ArchiveListingCommandEvent.set({ listingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** A listing that is not visible to the caller answers 404, the same as one that is not there. */
  /** Accepted at once: the listing moves when the operation runs; a listing already in an organisation, or one the caller does not own, is its error. */
  async moveToOrganisation(
    req: FastifyRequest<{ Params: { id: string }; Body: { organisationId: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      MoveListingToOrganisationCommandEvent.set({ listingId: req.params.id, organisationId: req.body.organisationId }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }

  async getMine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyListingsQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }

  /** Accepted at once: the listing is checked by the domain when the operation runs; one that is not published is its error. */
  async favourite(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      FavouriteListingCommandEvent.set({ listingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: removing a listing that is not saved changes nothing. */
  async unfavourite(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      UnfavouriteListingCommandEvent.set({ listingId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }
}
