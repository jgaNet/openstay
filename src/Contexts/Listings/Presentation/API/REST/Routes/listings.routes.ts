import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyListingController';
import {
  ActionResSchema,
  DeclareAmenitiesBodySchema,
  DeclareHouseRulesBodySchema,
  DeclareTouristTaxBodySchema,
  DescribeListingBodySchema,
  SetBookingModeBodySchema,
  LocateListingBodySchema,
  SetStayLimitsBodySchema,
  SetRegistrationNumberBodySchema,
  SetBookingWindowBodySchema,
  SetArrivalDaysBodySchema,
  SetListingCountryBodySchema,
  TranslateListingBodySchema,
  SetListingDefaultLanguageBodySchema,
  SetListingCurrencyBodySchema,
  GetListingTranslationsResSchema,
  DraftListingBodySchema,
  MoveListingToOrganisationBodySchema,
  DraftListingResSchema,
  GetListingResSchema,
  ReinstateListingBodySchema,
  ReinstateListingResSchema,
  VerifyListingBodySchema,
  VerifyListingResSchema,
  GetMyListingsResSchema,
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
