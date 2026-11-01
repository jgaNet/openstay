import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import {
  ConcurrencyConflictException,
  Exception,
  IResult,
  NotAllowedException,
  NotFoundException,
  UnknownException,
} from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import { DescriptionFields } from '@Contexts/Listings/Domain/Listing/DTOs';
import {
  ListingAlreadyPublished,
  ListingIsArchived,
  ListingNotPublished,
  ListingNotYours,
  NotAHost,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { ListingNotSaveable } from '@Contexts/Listings/Domain/Favourites/FavouriteExceptions';
import { StayLimitsFields } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { TouristTaxFields } from '@Contexts/Listings/Domain/Listing/TouristTax';
import { DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import {
  ArchiveListingCommandEvent,
  ArchiveListingCommandHandler,
  DeclareAmenitiesCommandEvent,
  DeclareAmenitiesCommandHandler,
  DeclareHouseRulesCommandEvent,
  DeclareHouseRulesCommandHandler,
  DescribeListingCommandEvent,
  DeclareTouristTaxCommandEvent,
  DeclareTouristTaxCommandHandler,
  SetDiscountsCommandEvent,
  SetDiscountsCommandHandler,
  SetBookingWindowCommandEvent,
  SetBookingWindowCommandHandler,
  SetArrivalDaysCommandEvent,
  SetArrivalDaysCommandHandler,
  DescribeListingCommandHandler,
  DraftListingCommandEvent,
  DraftListingCommandHandler,
  PublishListingCommandEvent,
  PublishListingCommandHandler,
  SetBookingModeCommandEvent,
  SetBookingModeCommandHandler,
  SetStayLimitsCommandEvent,
  SetStayLimitsCommandHandler,
  SetSeasonalPriceCommandEvent,
  SetSeasonalPriceCommandHandler,
  SetSeasonalPriceInListingsCommandEvent,
  SetSeasonalPriceInListingsCommandHandler,
  ClearSeasonalPricesCommandEvent,
  ClearSeasonalPricesCommandHandler,
  LocateListingCommandEvent,
  LocateListingCommandHandler,
  SuspendListingCommandEvent,
  SuspendListingCommandHandler,
  MoveListingToOrganisationCommandEvent,
  MoveListingToOrganisationCommandHandler,
} from '@Contexts/Listings/Application/Commands';
import {
  FavouriteListingCommandEvent,
  FavouriteListingCommandHandler,
  UnfavouriteListingCommandEvent,
  UnfavouriteListingCommandHandler,
} from '@Contexts/Listings/Application/Commands';
import {
  GetListingQueryHandler,
  GetMyFavouritesQueryHandler,
  GetMyListingsQueryHandler,
  GetNightlyPricesQueryHandler,
} from '@Contexts/Listings/Application/Queries';

/**
 * The listings' requests. Each command answers at once: a refusal is the Result's error, mapped to its
 * status here, and a refusal's own name is in the body. Only a signed-in caller changes a listing.
 */
export class ListingController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async draft(req: FastifyRequest<{ Body: DescriptionFields }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(DraftListingCommandHandler),
      DraftListingCommandEvent.set(req.body),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);

    reply.code(201);
    return result.data;
  }

  async describe(req: FastifyRequest<{ Params: { id: string }; Body: DescriptionFields }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(DescribeListingCommandHandler),
      DescribeListingCommandEvent.set({ ...req.body, id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async setStayLimits(req: FastifyRequest<{ Params: { id: string }; Body: StayLimitsFields }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetStayLimitsCommandHandler),
      SetStayLimitsCommandEvent.set({
        id: req.params.id,
        minNights: req.body.minNights,
        maxNights: req.body.maxNights,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async setSeasonalPrice(
    req: FastifyRequest<{ Params: { id: string }; Body: { from: string; to: string; nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetSeasonalPriceCommandHandler),
      SetSeasonalPriceCommandEvent.set({
        id: req.params.id,
        from: req.body.from,
        to: req.body.to,
        nightlyPrice: req.body.nightlyPrice,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  /** A host sets one seasonal price in several of their listings, all or nothing: any refusal changes none of them. */
  async setSeasonalPrices(
    req: FastifyRequest<{
      Body: { listingIds: string[]; from: string; to: string; nightlyPrice: number };
    }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetSeasonalPriceInListingsCommandHandler),
      SetSeasonalPriceInListingsCommandEvent.set({
        listingIds: req.body.listingIds,
        from: req.body.from,
        to: req.body.to,
        nightlyPrice: req.body.nightlyPrice,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async clearSeasonalPrices(
    req: FastifyRequest<{ Params: { id: string }; Body: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(ClearSeasonalPricesCommandHandler),
      ClearSeasonalPricesCommandEvent.set({ id: req.params.id, from: req.body.from, to: req.body.to }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async nightlyPrices(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    const result = await this.#module
      .getQuery(GetNightlyPricesQueryHandler)
      .handle({ id: req.params.id, from: req.query.from, to: req.query.to }, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async locate(
    req: FastifyRequest<{ Params: { id: string }; Body: { latitude: number; longitude: number } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(LocateListingCommandHandler),
      LocateListingCommandEvent.set({
        id: req.params.id,
        latitude: req.body.latitude,
        longitude: req.body.longitude,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async setBookingMode(req: FastifyRequest<{ Params: { id: string }; Body: { mode: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetBookingModeCommandHandler),
      SetBookingModeCommandEvent.set({ id: req.params.id, mode: req.body.mode }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async setDiscounts(req: FastifyRequest<{ Params: { id: string }; Body: DiscountsFields }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetDiscountsCommandHandler),
      SetDiscountsCommandEvent.set({
        id: req.params.id,
        weeklyPercent: req.body.weeklyPercent,
        monthlyPercent: req.body.monthlyPercent,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async setBookingWindow(
    req: FastifyRequest<{ Params: { id: string }; Body: BookingWindowFields }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetBookingWindowCommandHandler),
      SetBookingWindowCommandEvent.set({
        id: req.params.id,
        minNoticeDays: req.body.minNoticeDays,
        maxAdvanceDays: req.body.maxAdvanceDays,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async setArrivalDays(req: FastifyRequest<{ Params: { id: string }; Body: ArrivalDaysFields }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetArrivalDaysCommandHandler),
      SetArrivalDaysCommandEvent.set({
        id: req.params.id,
        checkInDays: req.body.checkInDays,
        checkOutDays: req.body.checkOutDays,
      }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async declareTouristTax(
    req: FastifyRequest<{ Params: { id: string }; Body: TouristTaxFields }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(DeclareTouristTaxCommandHandler),
      DeclareTouristTaxCommandEvent.set({ id: req.params.id, perGuestPerNight: req.body.perGuestPerNight }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async declareAmenities(
    req: FastifyRequest<{ Params: { id: string }; Body: { amenities: string[] } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(DeclareAmenitiesCommandHandler),
      DeclareAmenitiesCommandEvent.set({ id: req.params.id, amenities: req.body.amenities }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async declareHouseRules(
    req: FastifyRequest<{ Params: { id: string }; Body: HouseRulesFields }>,
    reply: FastifyReply,
  ) {
    const { pets, smoking, events, checkInFrom, checkOutBefore } = req.body;
    const result = await answerAtOnce(
      this.#module.getCommand(DeclareHouseRulesCommandHandler),
      DeclareHouseRulesCommandEvent.set({ id: req.params.id, pets, smoking, events, checkInFrom, checkOutBefore }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async publish(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(PublishListingCommandHandler),
      PublishListingCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async suspend(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(SuspendListingCommandHandler),
      SuspendListingCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async archive(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(ArchiveListingCommandHandler),
      ArchiveListingCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  /** A host moves one of their listings into an organisation they own; a listing already in one is refused. */
  async moveToOrganisation(
    req: FastifyRequest<{ Params: { id: string }; Body: { organisationId: string } }>,
    reply: FastifyReply,
  ) {
    const result = await answerAtOnce(
      this.#module.getCommand(MoveListingToOrganisationCommandHandler),
      MoveListingToOrganisationCommandEvent.set({ id: req.params.id, organisationId: req.body.organisationId }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async mine(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyListingsQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async favourite(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(FavouriteListingCommandHandler),
      FavouriteListingCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async unfavourite(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(UnfavouriteListingCommandHandler),
      UnfavouriteListingCommandEvent.set({ id: req.params.id }),
      req.executionContext,
    );
    return this.answerNoContent(reply, result);
  }

  async favourites(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyFavouritesQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private answerNoContent(reply: FastifyReply, result: IResult<unknown>) {
    if (result.isFailure()) return this.refuse(reply, result.error);
    reply.code(204);
    return undefined;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotAHost || error instanceof ListingNotYours) reply.code(403);
    else if (
      error instanceof ListingIsArchived ||
      error instanceof ListingAlreadyPublished ||
      error instanceof ListingNotPublished ||
      error instanceof ListingNotSaveable ||
      error instanceof ConcurrencyConflictException
    ) {
      reply.code(409);
    } else if (error instanceof UnknownException) reply.code(500);
    else reply.code(422);

    return { message: error.message };
  }
}
