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
import { SetListingCountryCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCountry/SetListingCountryCommandEvent';
import { TranslateListingCommandEvent } from '@Contexts/Listings/Application/Commands/TranslateListing/TranslateListingCommandEvent';
import { SetListingCurrencyCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCurrency/SetListingCurrencyCommandEvent';
import { SetListingDefaultLanguageCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingDefaultLanguage/SetListingDefaultLanguageCommandEvent';
import { GetListingTranslationsQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingTranslations/GetListingTranslationsQueryHandler';
import { SetRegistrationNumberCommandEvent } from '@Contexts/Listings/Application/Commands/SetRegistrationNumber/SetRegistrationNumberCommandEvent';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';
import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { ReinstateListingCommandEvent } from '@Contexts/Listings/Application/Commands/ReinstateListing/ReinstateListingCommandEvent';
import { VerifyListingCommandEvent } from '@Contexts/Listings/Application/Commands/VerifyListing/VerifyListingCommandEvent';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';

type ListingBody = {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  country?: string;
  currency?: string;
};

export class FastifyListingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the new listing's id is the operation's result. A caller nobody signed in is a 401. */
  async draft(req: FastifyRequest<{ Body: ListingBody }>, reply: FastifyReply) {
    return reply.acceptCommand(DraftListingCommandEvent.set(req.body));
  }

  async describe(req: FastifyRequest<{ Params: { id: string }; Body: ListingBody }>, reply: FastifyReply) {
    return reply.acceptCommand(DescribeListingCommandEvent.set({ ...req.body, listingId: req.params.id }));
  }

  /** Accepted at once: the place is checked by the domain when the operation runs; a latitude or a longitude out of range is its error. */
  async locate(
    req: FastifyRequest<{ Params: { id: string }; Body: { latitude: number; longitude: number } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(LocateListingCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: the country is checked by the domain when the operation runs; a code that is not a listed country is its error. */
  async setCountry(req: FastifyRequest<{ Params: { id: string }; Body: { country: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetListingCountryCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: the language, the title's length and the description's are checked by the domain when the operation runs. */
  async translate(
    req: FastifyRequest<{ Params: { id: string; lang: string }; Body: { title: string; description: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      TranslateListingCommandEvent.set({
        listingId: req.params.id,
        language: req.params.lang,
        title: req.body.title,
        description: req.body.description,
      }),
    );
  }

  /** Accepted at once: whether the language is a tag, and whether the listing has a text in it, are checked by the domain when the operation runs. */
  async setDefaultLanguage(
    req: FastifyRequest<{ Params: { id: string }; Body: { language: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetListingDefaultLanguageCommandEvent.set({ listingId: req.params.id, language: req.body.language }),
    );
  }

  /** Accepted at once: whether the code is a currency, and whether the listing may still change it, are checked by the domain (ADR 86). */
  async setCurrency(req: FastifyRequest<{ Params: { id: string }; Body: { currency: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      SetListingCurrencyCommandEvent.set({ listingId: req.params.id, currency: req.body.currency }),
    );
  }

  async getTranslations(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingTranslationsQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }

  /** Accepted at once: the shortest and the longest stay, in nights, are checked by the domain when the operation runs. */
  async setStayLimits(
    req: FastifyRequest<{ Params: { id: string }; Body: { minNights: number; maxNights: number } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SetStayLimitsCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: the number is checked by the domain when the operation runs; a number it does not hold is its error. */
  async setRegistrationNumber(
    req: FastifyRequest<{ Params: { id: string }; Body: { number: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetRegistrationNumberCommandEvent.set({ listingId: req.params.id, number: req.body.number }),
    );
  }

  /** Accepted at once: each day count is checked by the domain when the operation runs; a window it does not hold is its error. */
  async setBookingWindow(
    req: FastifyRequest<{ Params: { id: string }; Body: { minNoticeDays: number; maxAdvanceDays: number } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SetBookingWindowCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: each day is checked by the domain when the operation runs; a list it does not hold is its error. */
  async setArrivalDays(
    req: FastifyRequest<{ Params: { id: string }; Body: { checkInDays: string[]; checkOutDays: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SetArrivalDaysCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: the amenities are checked by the domain when the operation runs; a name it does not hold is its error. */
  async declareAmenities(
    req: FastifyRequest<{ Params: { id: string }; Body: { amenities: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      DeclareAmenitiesCommandEvent.set({ listingId: req.params.id, amenities: req.body.amenities }),
    );
  }

  /** Accepted at once: the times and the flags are checked by the domain when the operation runs; a value it does not hold is its error. */
  async declareHouseRules(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { pets: boolean; smoking: boolean; events: boolean; checkInFrom: string; checkOutBefore: string };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(DeclareHouseRulesCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: the mode is checked by the domain when the operation runs; a mode it does not hold is its error. */
  async setBookingMode(req: FastifyRequest<{ Params: { id: string }; Body: { mode: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetBookingModeCommandEvent.set({ listingId: req.params.id, mode: req.body.mode }));
  }

  /** Accepted at once: the tax is checked by the domain when the operation runs, and a caller who is not the host is its error. */
  async declareTouristTax(
    req: FastifyRequest<{ Params: { id: string }; Body: { perGuestPerNight: number } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(DeclareTouristTaxCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /**
   * The body is optional: a channel that requires an approval sends `{ approvalId }` (ADR 100); the web sends none. Its shape is
   * checked here, since a body schema would refuse the absence of one: anything but an object with a string is a 400.
   */
  async publish(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(PublishListingCommandEvent.set({ listingId: req.params.id, approvalId }));
  }

  async suspend(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SuspendListingCommandEvent.set({ listingId: req.params.id }));
  }

  /** Reinstates a listing an upheld report suspended: `{ id, status }` once it is done, a refusal named by its rule otherwise. */
  async reinstate(req: FastifyRequest<{ Params: { id: string }; Body: { note: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(ReinstateListingCommandEvent.set({ listingId: req.params.id, note: req.body.note }));
  }

  /** Verifies a listing an administrator checked: `{ id, verifiedAt }` once it is done, a refusal named by its rule otherwise (feature 70). */
  async verify(req: FastifyRequest<{ Params: { id: string }; Body: { note: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(VerifyListingCommandEvent.set({ listingId: req.params.id, note: req.body.note }));
  }

  /** The body is optional, as the publication's: `{ approvalId }` from a channel that requires one (ADR 100); the web sends none. */
  async archive(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(ArchiveListingCommandEvent.set({ listingId: req.params.id, approvalId }));
  }

  /** A listing that is not visible to the caller answers 404, the same as one that is not there. */
  /** Accepted at once: the listing moves when the operation runs; a listing already in an organisation, or one the caller does not own, is its error. */
  async moveToOrganisation(
    req: FastifyRequest<{ Params: { id: string }; Body: { organisationId: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      MoveListingToOrganisationCommandEvent.set({ listingId: req.params.id, organisationId: req.body.organisationId }),
    );
  }

  /** The listing in the language the reader's `Accept-Language` matches best, the default when none does. */
  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingQueryHandler)
      .handle(
        { listingId: req.params.id, acceptLanguage: req.headers['accept-language'] ?? null },
        req.executionContext,
      );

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
    return reply.acceptCommand(FavouriteListingCommandEvent.set({ listingId: req.params.id }));
  }

  /** Accepted at once: removing a listing that is not saved changes nothing. */
  async unfavourite(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(UnfavouriteListingCommandEvent.set({ listingId: req.params.id }));
  }
}

/** The shape of an optional `{ approvalId }` body (ADR 100): the id, undefined when no body or none was sent, INVALID otherwise. */
const INVALID = Symbol('invalid body');
function optionalApprovalId(body: unknown): string | undefined | typeof INVALID {
  if (body === undefined || body === null || body === '') return undefined;
  if (typeof body !== 'object') return INVALID;
  const approvalId = (body as { approvalId?: unknown }).approvalId;
  if (approvalId === undefined) return undefined;
  return typeof approvalId === 'string' ? approvalId : INVALID;
}
