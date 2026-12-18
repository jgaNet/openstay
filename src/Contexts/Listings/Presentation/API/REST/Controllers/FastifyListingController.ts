import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { GetListingSettingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingSettings/GetListingSettingsQueryHandler';
import { ProposeSettingCommandEvent } from '@Contexts/Listings/Application/Commands/ProposeSetting/ProposeSettingCommandEvent';
import { AcceptSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/AcceptSettingProposal/AcceptSettingProposalCommandEvent';
import { MergeSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/MergeSettingProposal/MergeSettingProposalCommandEvent';
import { RefuseSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/RefuseSettingProposal/RefuseSettingProposalCommandEvent';
import { ListSettingProposalsQueryHandler } from '@Contexts/Listings/Application/Queries/ListSettingProposals/ListSettingProposalsQueryHandler';
import { DeclareSettingsCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareSettings/DeclareSettingsCommandEvent';
import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DeclareTouristTaxCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandEvent';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';
import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { SetFreeHostingCommandEvent } from '@Contexts/Listings/Application/Commands/SetFreeHosting/SetFreeHostingCommandEvent';
import { SetEventVenueCommandEvent } from '@Contexts/Listings/Application/Commands/SetEventVenue/SetEventVenueCommandEvent';
import { GetEventTypesQueryHandler } from '@Contexts/Listings/Application/Queries/GetEventTypes/GetEventTypesQueryHandler';
import { SetListingVisibilityCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingVisibility/SetListingVisibilityCommandEvent';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { SetListingTimeZoneCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingTimeZone/SetListingTimeZoneCommandEvent';
import { SetArrivalInstructionsCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalInstructions/SetArrivalInstructionsCommandEvent';
import { SetLocalTipsCommandEvent } from '@Contexts/Listings/Application/Commands/SetLocalTips/SetLocalTipsCommandEvent';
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
import { GetListingChecklistQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingChecklist/GetListingChecklistQueryHandler';
import { SendVerificationDocumentCommandEvent } from '@Contexts/Listings/Application/Commands/SendVerificationDocument/SendVerificationDocumentCommandEvent';
import { RequestListingVerificationCommandEvent } from '@Contexts/Listings/Application/Commands/RequestListingVerification/RequestListingVerificationCommandEvent';
import { RefuseListingVerificationCommandEvent } from '@Contexts/Listings/Application/Commands/RefuseListingVerification/RefuseListingVerificationCommandEvent';
import { GetListingHistoryQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingHistory/GetListingHistoryQueryHandler';
import { GetListingVerificationQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingVerification/GetListingVerificationQueryHandler';
import { GetListingToModerateQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingToModerate/GetListingToModerateQueryHandler';
import { ListVerificationRequestsQueryHandler } from '@Contexts/Listings/Application/Queries/ListVerificationRequests/ListVerificationRequestsQueryHandler';
import { GetVerificationDocumentQueryHandler } from '@Contexts/Listings/Application/Queries/GetVerificationDocument/GetVerificationDocumentQueryHandler';
import { AddListingPhotoCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhoto/AddListingPhotoCommandEvent';
import { OpenPhotoUploadLinkCommandEvent } from '@Contexts/Listings/Application/Commands/OpenPhotoUploadLink/OpenPhotoUploadLinkCommandEvent';
import { ClosePhotoUploadLinkCommandEvent } from '@Contexts/Listings/Application/Commands/ClosePhotoUploadLink/ClosePhotoUploadLinkCommandEvent';
import { AddListingPhotoByLinkCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhotoByLink/AddListingPhotoByLinkCommandEvent';
import { GetPhotoUploadLinkQueryHandler } from '@Contexts/Listings/Application/Queries/GetPhotoUploadLink/GetPhotoUploadLinkQueryHandler';
import { AddListingPhotoFromUrlCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhotoFromUrl/AddListingPhotoFromUrlCommandEvent';
import {
  ImportListingPhotosCommandEvent,
  PhotoImportFile,
} from '@Contexts/Listings/Application/Commands/ImportListingPhotos/ImportListingPhotosCommandEvent';
import { ReorderListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/ReorderListingPhotos/ReorderListingPhotosCommandEvent';
import { RemoveListingPhotoCommandEvent } from '@Contexts/Listings/Application/Commands/RemoveListingPhoto/RemoveListingPhotoCommandEvent';

type ListingBody = {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice?: number | null;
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
    req: FastifyRequest<{
      Params: { id: string };
      Body: { latitude?: number; longitude?: number; address?: string; postalCode?: string };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(LocateListingCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: the country is checked by the domain when the operation runs; a code that is not a listed country is its error. */
  async setCountry(req: FastifyRequest<{ Params: { id: string }; Body: { country: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetListingCountryCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: whether the tz database knows the name is checked by the domain when the operation runs. */
  async setTimeZone(req: FastifyRequest<{ Params: { id: string }; Body: { timeZone: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      SetListingTimeZoneCommandEvent.set({ listingId: req.params.id, timeZone: req.body.timeZone }),
    );
  }

  /** Accepted at once: the instructions' length is checked by the domain when the operation runs. */
  async setArrivalInstructions(
    req: FastifyRequest<{ Params: { id: string }; Body: { instructions: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetArrivalInstructionsCommandEvent.set({ listingId: req.params.id, instructions: req.body.instructions }),
    );
  }

  /** Accepted at once: the tips' length is checked by the domain when the operation runs. */
  async setLocalTips(req: FastifyRequest<{ Params: { id: string }; Body: { tips: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetLocalTipsCommandEvent.set({ listingId: req.params.id, tips: req.body.tips }));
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

  /** The closed list of settings, family by family, in the reader's language (ADR 122). */
  async getSettings(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingSettingsQueryHandler)
      .handle({ acceptLanguage: req.headers['accept-language'] ?? null }, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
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

  /** Accepted at once: the settings are checked by the domain when the operation runs; a name it does not hold is its error. */
  async declareSettings(
    req: FastifyRequest<{ Params: { id: string }; Body: { settings: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      DeclareSettingsCommandEvent.set({ listingId: req.params.id, settings: req.body.settings }),
    );
  }

  /** Accepted at once: the wording and the family are checked by the domain when the operation runs (ADR 124). */
  async proposeSetting(
    req: FastifyRequest<{ Params: { id: string }; Body: { wording: string; family: string } }>,
    reply: FastifyReply,
  ) {
    const { wording, family } = req.body;
    return reply.acceptCommand(ProposeSettingCommandEvent.set({ listingId: req.params.id, wording, family }));
  }

  /** The proposed settings waiting for an administrator (ADR 124); 403 to anyone else. */
  async listSettingProposals(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(ListSettingProposalsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }

  /** Decided at once, by an administrator (ADR 124). */
  async acceptSettingProposal(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { name: string; family: string; labels: { fr: string; en: string }; approvalId?: string };
    }>,
    reply: FastifyReply,
  ) {
    const { name, family, labels, approvalId } = req.body;
    return reply.awaitCommand(
      AcceptSettingProposalCommandEvent.set({ proposalId: req.params.id, name, family, labels, approvalId }),
    );
  }

  /** Decided at once, by an administrator (ADR 124). */
  async mergeSettingProposal(
    req: FastifyRequest<{ Params: { id: string }; Body: { into: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    const { into, approvalId } = req.body;
    return reply.awaitCommand(MergeSettingProposalCommandEvent.set({ proposalId: req.params.id, into, approvalId }));
  }

  /** Decided at once, by an administrator (ADR 124). */
  async refuseSettingProposal(
    req: FastifyRequest<{ Params: { id: string }; Body: { reason: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    const { reason, approvalId } = req.body;
    return reply.awaitCommand(RefuseSettingProposalCommandEvent.set({ proposalId: req.params.id, reason, approvalId }));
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

  async setFreeHosting(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { free: boolean; maxNights?: number | null; cardRequired?: boolean };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetFreeHostingCommandEvent.set({
        listingId: req.params.id,
        free: req.body.free,
        maxNights: req.body.maxNights,
        cardRequired: req.body.cardRequired,
      }),
    );
  }

  /** Accepted at once: the venue is checked by the domain when the operation runs; a value it does not hold is its error. */
  async setEventVenue(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { venue: boolean; attendees?: number; sleeps?: number; eventTypes?: string[]; deposit?: number };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetEventVenueCommandEvent.set({
        listingId: req.params.id,
        venue: req.body.venue,
        attendees: req.body.attendees,
        sleeps: req.body.sleeps,
        eventTypes: req.body.eventTypes,
        deposit: req.body.deposit,
      }),
    );
  }

  /** The closed list of events a venue may take, in the reader's language (the event-venues storm). */
  async eventTypes(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetEventTypesQueryHandler)
      .handle({ acceptLanguage: req.headers['accept-language'] ?? null }, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
  }

  /** Accepted at once: the visibility is checked by the domain when the operation runs; a value it does not hold is its error. */
  async setVisibility(
    req: FastifyRequest<{ Params: { id: string }; Body: { visibility: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetListingVisibilityCommandEvent.set({ listingId: req.params.id, visibility: req.body.visibility }),
    );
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
  async reinstate(
    req: FastifyRequest<{ Params: { id: string }; Body: { note: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    const { note, approvalId } = req.body;
    return reply.awaitCommand(ReinstateListingCommandEvent.set({ listingId: req.params.id, note, approvalId }));
  }

  /** Verifies a listing an administrator checked: `{ id, verifiedAt }` once it is done, a refusal named by its rule otherwise (feature 70). */
  async verify(
    req: FastifyRequest<{ Params: { id: string }; Body: { note: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    const { note, approvalId } = req.body;
    return reply.awaitCommand(VerifyListingCommandEvent.set({ listingId: req.params.id, note, approvalId }));
  }

  /** The body is optional, as the publication's: `{ approvalId }` from a channel that requires one (ADR 100); the web sends none. */
  async archive(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(ArchiveListingCommandEvent.set({ listingId: req.params.id, approvalId }));
  }

  /**
   * The file is the body, its kind and its name the query: the listing checks who sends it, the kind, the name, the size and the type
   * read from the bytes when the operation runs; the document as it is kept is the operation's result (feature 106).
   */
  async sendVerificationDocument(
    req: FastifyRequest<{
      Params: { id: string };
      Querystring: { kind: string; name: string };
      Body: Buffer | undefined;
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SendVerificationDocumentCommandEvent.set({
        listingId: req.params.id,
        kind: req.query.kind,
        name: req.query.name,
        bytes: new Uint8Array(req.body ?? []),
      }),
    );
  }

  /**
   * Accepted at once: the photo's name, type and size, who adds it, the count and whether a store is configured are decided when the
   * operation runs; its result is the photo as it is kept, with its public address (feature listing-photos).
   */
  async addPhoto(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { name: string }; Body: Buffer | undefined }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      AddListingPhotoCommandEvent.set({
        listingId: req.params.id,
        name: req.query.name,
        bytes: new Uint8Array(req.body ?? []),
      }),
    );
  }

  /** Answered at once, since the assistant hands the link on (ADR 130): the page it opens and when it expires. */
  async openPhotoUploadLink(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(OpenPhotoUploadLinkCommandEvent.set({ listingId: req.params.id }));
  }

  /** Accepted at once: who closes it is decided when the operation runs (ADR 130). */
  async closePhotoUploadLink(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ClosePhotoUploadLinkCommandEvent.set({ listingId: req.params.id }));
  }

  /** The upload link as its page reads it, for whoever holds it (ADR 130); a link nobody opened is a 404. */
  async getPhotoUploadLink(req: FastifyRequest<{ Params: { secret: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetPhotoUploadLinkQueryHandler)
      .handle({ secret: req.params.secret }, req.executionContext);
    if (result.isFailure()) {
      const error = result.error as { type?: string; message: string };
      return reply.code(404).send({ error: error.type, message: error.message });
    }
    return result.data;
  }

  /**
   * Accepted at once, without signing in: the link is the proof (ADR 130). Whether it is still open, and the photo's name, type and
   * size, are decided when the operation runs; its result is the photo as it is kept.
   */
  async addPhotoByLink(
    req: FastifyRequest<{ Params: { secret: string }; Querystring: { name: string }; Body: Buffer | undefined }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      AddListingPhotoByLinkCommandEvent.set({
        secret: req.params.secret,
        name: req.query.name,
        bytes: new Uint8Array(req.body ?? []),
      }),
    );
  }

  /** Accepted at once: whether the address may be fetched, and what it holds, are decided when the operation runs; its result is the photo as it is kept. */
  async addPhotoFromUrl(req: FastifyRequest<{ Params: { id: string }; Body: { url: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(AddListingPhotoFromUrlCommandEvent.set({ listingId: req.params.id, url: req.body.url }));
  }

  /**
   * Accepted at once (feature import-listing-photos): how many files, and whether each is a photo, is decided when the operation runs;
   * its result answers each file on its own.
   */
  async importPhotos(
    req: FastifyRequest<{ Params: { id: string }; Body: { photos: PhotoImportFile[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ImportListingPhotosCommandEvent.set({ listingId: req.params.id, photos: req.body.photos }),
    );
  }

  /** Accepted at once: whether the order is the listing's photos, each once, is decided when the operation runs; its result is the photos in their new order. */
  async reorderPhotos(
    req: FastifyRequest<{ Params: { id: string }; Body: { photoIds: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ReorderListingPhotosCommandEvent.set({ listingId: req.params.id, photoIds: req.body.photoIds }),
    );
  }

  /** Accepted at once: whether the listing has the photo is decided when the operation runs; its result is the photos left. */
  async removePhoto(req: FastifyRequest<{ Params: { id: string; photo: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      RemoveListingPhotoCommandEvent.set({ listingId: req.params.id, photoId: req.params.photo }),
    );
  }

  /** Accepted at once: whether both documents were sent, and whether a request may be made, are decided when the operation runs (feature 106). */
  async requestVerification(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RequestListingVerificationCommandEvent.set({ listingId: req.params.id }));
  }

  /** Refuses the verification request pending on a listing, with the reason the host reads: `{ id, refusedAt }` once it is done, a refusal named by its rule otherwise (feature 106). */
  async refuseVerification(
    req: FastifyRequest<{ Params: { id: string }; Body: { reason: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    const { reason, approvalId } = req.body;
    return reply.awaitCommand(
      RefuseListingVerificationCommandEvent.set({ listingId: req.params.id, reason, approvalId }),
    );
  }

  /**
   * What happened at the listing, newest first, as the caller reads it (ADR 167): 401 to no one signed in, 404 for a listing that is
   * not there, 403 (`ListingHistoryNotYours`) to anyone who is neither an administrator, nor of its host side, nor one of its travellers.
   */
  async getHistory(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetListingHistoryQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    if (result.isFailure())
      return reply
        .code(result.error.type === 'NotFound' ? 404 : 403)
        .send({ error: result.error.type, message: result.error.message });
    return result.data;
  }

  /** Where the listing's verification stands, to its host side; to anyone else, and for an id that is not there, a 404 (feature 106). */
  async getVerification(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetListingVerificationQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }

  /** The verification requests pending, the oldest first, to an administrator; 403 to anyone else (feature 106). */
  async listVerificationRequests(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(ListVerificationRequestsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }

  /** A listing as an administrator decides on it, whatever its status (ADR 117); 403 to anyone else, 404 for an id that is not there. */
  async getListingToModerate(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetListingToModerateQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }

  /** A document's bytes as sent, with their type, to an administrator; 403 to anyone else, and a 404 for a document that is not there or was discarded (feature 106). */
  async getVerificationDocument(
    req: FastifyRequest<{ Params: { id: string; document: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetVerificationDocumentQueryHandler)
      .handle({ listingId: req.params.id, documentId: req.params.document }, req.executionContext);
    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return reply.type(result.data.type).send(Buffer.from(result.data.bytes));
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

  /** The checklist of the listing's journey towards its publication, or of the journey before the draft without an id. */
  async getChecklist(
    req: FastifyRequest<{ Params: { id?: string }; Querystring: { skip?: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetListingChecklistQueryHandler).handle(
      {
        listingId: req.params.id ?? null,
        acceptLanguage: req.headers['accept-language'] ?? null,
        skip: (req.query.skip ?? '')
          .split(',')
          .map(step => step.trim())
          .filter(Boolean),
      },
      req.executionContext,
    );

    if (result.isFailure()) {
      const status = { NotFound: 404, ListingIsArchived: 409 }[result.error.type] ?? 401;
      return reply.code(status).send({ message: result.error.message });
    }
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
