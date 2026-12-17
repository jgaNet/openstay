import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { VerificationDocumentFile } from '@Contexts/Listings/Domain/Listing/VerificationDocumentFile';
import { FastifyListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyListingController';
import {
  ActionResSchema,
  DeclareAmenitiesBodySchema,
  DeclareSettingsBodySchema,
  ProposeSettingBodySchema,
  AcceptSettingProposalBodySchema,
  MergeSettingProposalBodySchema,
  RefuseSettingProposalBodySchema,
  DecideSettingProposalResSchema,
  ListSettingProposalsResSchema,
  DeclareHouseRulesBodySchema,
  DeclareTouristTaxBodySchema,
  DescribeListingBodySchema,
  SetBookingModeBodySchema,
  SetFreeHostingBodySchema,
  SetEventVenueBodySchema,
  GetEventTypesResSchema,
  SetListingVisibilityBodySchema,
  LocateListingBodySchema,
  SetStayLimitsBodySchema,
  SetRegistrationNumberBodySchema,
  SetBookingWindowBodySchema,
  SetArrivalDaysBodySchema,
  SetListingCountryBodySchema,
  SetListingTimeZoneBodySchema,
  SetArrivalInstructionsBodySchema,
  SetLocalTipsBodySchema,
  TranslateListingBodySchema,
  SetListingDefaultLanguageBodySchema,
  SetListingCurrencyBodySchema,
  GetListingTranslationsResSchema,
  GetListingSettingsResSchema,
  DraftListingBodySchema,
  MoveListingToOrganisationBodySchema,
  DraftListingResSchema,
  GetListingResSchema,
  ReinstateListingBodySchema,
  ReinstateListingResSchema,
  VerifyListingBodySchema,
  VerifyListingResSchema,
  GetMyListingsResSchema,
  GetListingChecklistQuerySchema,
  GetListingChecklistResSchema,
  SendVerificationDocumentQuerySchema,
  RefuseListingVerificationBodySchema,
  RefuseListingVerificationResSchema,
  GetListingVerificationResSchema,
  GetListingHistoryResSchema,
  ListVerificationRequestsResSchema,
  GetListingToModerateResSchema,
  AddListingPhotoQuerySchema,
  GetPhotoUploadLinkResSchema,
  OpenPhotoUploadLinkResSchema,
  AddListingPhotoFromUrlBodySchema,
  ImportListingPhotosBodySchema,
  ReorderListingPhotosBodySchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';

export const listingRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyListingController({ module: listingsModule });

  fastify.post(
    '/listings',
    { schema: { tags: ['listings'], body: DraftListingBodySchema, response: DraftListingResSchema } },
    controller.draft.bind(controller),
  );

  fastify.put(
    '/listings/:id',
    { schema: { tags: ['listings'], body: DescribeListingBodySchema, response: ActionResSchema } },
    controller.describe.bind(controller),
  );

  fastify.put(
    '/listings/:id/stay-limits',
    { schema: { tags: ['listings'], body: SetStayLimitsBodySchema, response: ActionResSchema } },
    controller.setStayLimits.bind(controller),
  );

  fastify.put(
    '/listings/:id/registration-number',
    { schema: { tags: ['listings'], body: SetRegistrationNumberBodySchema, response: ActionResSchema } },
    controller.setRegistrationNumber.bind(controller),
  );

  fastify.put(
    '/listings/:id/booking-window',
    { schema: { tags: ['listings'], body: SetBookingWindowBodySchema, response: ActionResSchema } },
    controller.setBookingWindow.bind(controller),
  );

  fastify.put(
    '/listings/:id/arrival-days',
    { schema: { tags: ['listings'], body: SetArrivalDaysBodySchema, response: ActionResSchema } },
    controller.setArrivalDays.bind(controller),
  );

  fastify.put(
    '/listings/:id/location',
    { schema: { tags: ['listings'], body: LocateListingBodySchema, response: ActionResSchema } },
    controller.locate.bind(controller),
  );

  fastify.put(
    '/listings/:id/country',
    { schema: { tags: ['listings'], body: SetListingCountryBodySchema, response: ActionResSchema } },
    controller.setCountry.bind(controller),
  );

  fastify.put(
    '/listings/:id/time-zone',
    { schema: { tags: ['listings'], body: SetListingTimeZoneBodySchema, response: ActionResSchema } },
    controller.setTimeZone.bind(controller),
  );

  fastify.put(
    '/listings/:id/arrival-instructions',
    { schema: { tags: ['listings'], body: SetArrivalInstructionsBodySchema, response: ActionResSchema } },
    controller.setArrivalInstructions.bind(controller),
  );

  fastify.put(
    '/listings/:id/local-tips',
    { schema: { tags: ['listings'], body: SetLocalTipsBodySchema, response: ActionResSchema } },
    controller.setLocalTips.bind(controller),
  );

  fastify.put(
    '/listings/:id/translations/:lang',
    { schema: { tags: ['listings'], body: TranslateListingBodySchema, response: ActionResSchema } },
    controller.translate.bind(controller),
  );

  fastify.put(
    '/listings/:id/currency',
    { schema: { tags: ['listings'], body: SetListingCurrencyBodySchema, response: ActionResSchema } },
    controller.setCurrency.bind(controller),
  );

  fastify.put(
    '/listings/:id/default-language',
    { schema: { tags: ['listings'], body: SetListingDefaultLanguageBodySchema, response: ActionResSchema } },
    controller.setDefaultLanguage.bind(controller),
  );

  fastify.get(
    '/listing-settings',
    { schema: { tags: ['listings'], response: GetListingSettingsResSchema } },
    controller.getSettings.bind(controller),
  );

  fastify.get(
    '/listings/:id/translations',
    { schema: { tags: ['listings'], response: GetListingTranslationsResSchema } },
    controller.getTranslations.bind(controller),
  );

  fastify.put(
    '/listings/:id/amenities',
    { schema: { tags: ['listings'], body: DeclareAmenitiesBodySchema, response: ActionResSchema } },
    controller.declareAmenities.bind(controller),
  );

  fastify.put(
    '/listings/:id/settings',
    { schema: { tags: ['listings'], body: DeclareSettingsBodySchema, response: ActionResSchema } },
    controller.declareSettings.bind(controller),
  );

  fastify.post(
    '/listings/:id/setting-proposals',
    { schema: { tags: ['listings'], body: ProposeSettingBodySchema, response: ActionResSchema } },
    controller.proposeSetting.bind(controller),
  );

  fastify.get(
    '/admin/setting-proposals',
    { schema: { tags: ['listings'], response: ListSettingProposalsResSchema } },
    controller.listSettingProposals.bind(controller),
  );

  fastify.post(
    '/admin/setting-proposals/:id/accept',
    { schema: { tags: ['listings'], body: AcceptSettingProposalBodySchema, response: DecideSettingProposalResSchema } },
    controller.acceptSettingProposal.bind(controller),
  );

  fastify.post(
    '/admin/setting-proposals/:id/merge',
    { schema: { tags: ['listings'], body: MergeSettingProposalBodySchema, response: DecideSettingProposalResSchema } },
    controller.mergeSettingProposal.bind(controller),
  );

  fastify.post(
    '/admin/setting-proposals/:id/refuse',
    { schema: { tags: ['listings'], body: RefuseSettingProposalBodySchema, response: DecideSettingProposalResSchema } },
    controller.refuseSettingProposal.bind(controller),
  );

  fastify.put(
    '/listings/:id/house-rules',
    { schema: { tags: ['listings'], body: DeclareHouseRulesBodySchema, response: ActionResSchema } },
    controller.declareHouseRules.bind(controller),
  );

  fastify.put(
    '/listings/:id/booking-mode',
    { schema: { tags: ['listings'], body: SetBookingModeBodySchema, response: ActionResSchema } },
    controller.setBookingMode.bind(controller),
  );

  fastify.put(
    '/listings/:id/free-hosting',
    { schema: { tags: ['listings'], body: SetFreeHostingBodySchema, response: ActionResSchema } },
    controller.setFreeHosting.bind(controller),
  );

  fastify.put(
    '/listings/:id/event-venue',
    { schema: { tags: ['listings'], body: SetEventVenueBodySchema, response: ActionResSchema } },
    controller.setEventVenue.bind(controller),
  );

  fastify.get(
    '/event-types',
    { schema: { tags: ['listings'], response: GetEventTypesResSchema } },
    controller.eventTypes.bind(controller),
  );

  fastify.put(
    '/listings/:id/visibility',
    { schema: { tags: ['listings'], body: SetListingVisibilityBodySchema, response: ActionResSchema } },
    controller.setVisibility.bind(controller),
  );

  fastify.put(
    '/listings/:id/tourist-tax',
    { schema: { tags: ['listings'], body: DeclareTouristTaxBodySchema, response: ActionResSchema } },
    controller.declareTouristTax.bind(controller),
  );

  fastify.post(
    '/listings/:id/publish',
    // No body schema: the body is optional (the web sends none, Fastify would refuse its absence), and the controller checks its shape.
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.publish.bind(controller),
  );

  fastify.post(
    '/listings/:id/suspend',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.suspend.bind(controller),
  );

  fastify.post(
    '/admin/listings/:id/reinstate',
    {
      schema: {
        tags: ['listings'],
        body: ReinstateListingBodySchema,
        response: ReinstateListingResSchema,
      },
    },
    controller.reinstate.bind(controller),
  );

  fastify.post(
    '/admin/listings/:id/verify',
    {
      schema: {
        tags: ['listings'],
        body: VerifyListingBodySchema,
        response: VerifyListingResSchema,
      },
    },
    controller.verify.bind(controller),
  );

  // A verification document's body is the file itself, as a transfer proof's is (ADR 76). The parser is scoped to this plugin; the
  // file is kept as bytes, and its size is limited to the largest file the domain accepts, so a larger body is answered 413 before it
  // is read (feature 106).
  fastify.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, next) => {
    next(null, body);
  });
  fastify.post(
    '/listings/:id/verification-documents',
    {
      bodyLimit: VerificationDocumentFile.MAX_BYTES,
      schema: { tags: ['listings'], querystring: SendVerificationDocumentQuerySchema, response: ActionResSchema },
    },
    controller.sendVerificationDocument.bind(controller),
  );

  // The photos of a listing (feature listing-photos, ADR 108): the bytes themselves, as a verification document is sent, under the
  // same parser; the body limit is the domain's cap, so a larger body is a 413 before anything runs. A photo is added to the
  // collection the URL names; from an address it is an action; the order is a part replaced wholesale; a removal is an action on
  // the photo, named, as every removal of a thing with a lifecycle is (ADR 53).
  fastify.post(
    '/listings/:id/photos',
    {
      bodyLimit: ListingPhotoFile.MAX_BYTES,
      schema: { tags: ['listings'], querystring: AddListingPhotoQuerySchema, response: ActionResSchema },
    },
    controller.addPhoto.bind(controller),
  );

  // An upload link (ADR 130): opened by the host and answered at once, since the assistant hands it on; closed as an action; read
  // and sent through by whoever holds it, without signing in — the secret in the path is the proof.
  fastify.post(
    '/listings/:id/photo-upload-link/open',
    { schema: { tags: ['listings'], response: OpenPhotoUploadLinkResSchema } },
    controller.openPhotoUploadLink.bind(controller),
  );

  fastify.post(
    '/listings/:id/photo-upload-link/close',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.closePhotoUploadLink.bind(controller),
  );

  fastify.get(
    '/photo-upload-links/:secret',
    { schema: { tags: ['listings'], response: GetPhotoUploadLinkResSchema } },
    controller.getPhotoUploadLink.bind(controller),
  );

  fastify.post(
    '/photo-upload-links/:secret/photos',
    {
      bodyLimit: ListingPhotoFile.MAX_BYTES,
      schema: { tags: ['listings'], querystring: AddListingPhotoQuerySchema, response: ActionResSchema },
    },
    controller.addPhotoByLink.bind(controller),
  );

  fastify.post(
    '/listings/:id/photos/from-url',
    { schema: { tags: ['listings'], body: AddListingPhotoFromUrlBodySchema, response: ActionResSchema } },
    controller.addPhotoFromUrl.bind(controller),
  );

  fastify.post(
    '/listings/:id/photos/import',
    { schema: { tags: ['listings'], body: ImportListingPhotosBodySchema, response: ActionResSchema } },
    controller.importPhotos.bind(controller),
  );

  fastify.put(
    '/listings/:id/photos/order',
    { schema: { tags: ['listings'], body: ReorderListingPhotosBodySchema, response: ActionResSchema } },
    controller.reorderPhotos.bind(controller),
  );

  fastify.post(
    '/listings/:id/photos/:photo/remove',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.removePhoto.bind(controller),
  );

  fastify.post(
    '/listings/:id/verification-request',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.requestVerification.bind(controller),
  );

  fastify.get(
    '/listings/:id/history',
    { schema: { tags: ['listings'], response: GetListingHistoryResSchema } },
    controller.getHistory.bind(controller),
  );

  fastify.get(
    '/listings/:id/verification',
    { schema: { tags: ['listings'], response: GetListingVerificationResSchema } },
    controller.getVerification.bind(controller),
  );

  fastify.post(
    '/admin/listings/:id/verification/refuse',
    {
      schema: {
        tags: ['listings'],
        body: RefuseListingVerificationBodySchema,
        response: RefuseListingVerificationResSchema,
      },
    },
    controller.refuseVerification.bind(controller),
  );

  fastify.get(
    '/admin/verification-requests',
    { schema: { tags: ['listings'], response: ListVerificationRequestsResSchema } },
    controller.listVerificationRequests.bind(controller),
  );

  fastify.get(
    '/admin/listings/:id',
    { schema: { tags: ['listings'], response: GetListingToModerateResSchema } },
    controller.getListingToModerate.bind(controller),
  );

  // A document's bytes, not JSON: no response schema, and its refusals are the same JSON as the other reads.
  fastify.get(
    '/admin/listings/:id/verification-documents/:document',
    controller.getVerificationDocument.bind(controller),
  );

  fastify.post(
    '/listings/:id/archive',
    // No body schema: the body is optional (the web sends none), and the controller checks its shape (ADR 100).
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.archive.bind(controller),
  );

  fastify.post(
    '/listings/:id/move-to-organisation',
    { schema: { tags: ['listings'], body: MoveListingToOrganisationBodySchema, response: ActionResSchema } },
    controller.moveToOrganisation.bind(controller),
  );

  fastify.post(
    '/listings/:id/favourite',
    { schema: { tags: ['favourites'], response: ActionResSchema } },
    controller.favourite.bind(controller),
  );

  fastify.post(
    '/listings/:id/unfavourite',
    { schema: { tags: ['favourites'], response: ActionResSchema } },
    controller.unfavourite.bind(controller),
  );

  fastify.get(
    '/listings/checklist',
    {
      schema: {
        tags: ['listings'],
        querystring: GetListingChecklistQuerySchema,
        response: GetListingChecklistResSchema,
      },
    },
    controller.getChecklist.bind(controller),
  );

  fastify.get(
    '/listings/:id/checklist',
    {
      schema: {
        tags: ['listings'],
        querystring: GetListingChecklistQuerySchema,
        response: GetListingChecklistResSchema,
      },
    },
    controller.getChecklist.bind(controller),
  );

  fastify.get(
    '/listings/mine',
    { schema: { tags: ['listings'], response: GetMyListingsResSchema } },
    controller.getMine.bind(controller),
  );

  fastify.get(
    '/listings/:id',
    { schema: { tags: ['listings'], response: GetListingResSchema } },
    controller.get.bind(controller),
  );

  done();
};
