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
  SetStayLimitsBodySchema,
  DraftListingBodySchema,
  DraftListingResSchema,
  GetListingResSchema,
  GetMyListingsResSchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';

export const listingRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyListingController({ module: listingsModule });

  fastify.post(
    '/',
    { schema: { tags: ['listings'], body: DraftListingBodySchema, response: DraftListingResSchema } },
    controller.draft.bind(controller),
  );

  fastify.put(
    '/:id',
    { schema: { tags: ['listings'], body: DescribeListingBodySchema, response: ActionResSchema } },
    controller.describe.bind(controller),
  );

  fastify.put(
    '/:id/stay-limits',
    { schema: { tags: ['listings'], body: SetStayLimitsBodySchema, response: ActionResSchema } },
    controller.setStayLimits.bind(controller),
  );

  fastify.put(
    '/:id/amenities',
    { schema: { tags: ['listings'], body: DeclareAmenitiesBodySchema, response: ActionResSchema } },
    controller.declareAmenities.bind(controller),
  );

  fastify.put(
    '/:id/house-rules',
    { schema: { tags: ['listings'], body: DeclareHouseRulesBodySchema, response: ActionResSchema } },
    controller.declareHouseRules.bind(controller),
  );

  fastify.put(
    '/:id/booking-mode',
    { schema: { tags: ['listings'], body: SetBookingModeBodySchema, response: ActionResSchema } },
    controller.setBookingMode.bind(controller),
  );

  fastify.put(
    '/:id/tourist-tax',
    { schema: { tags: ['listings'], body: DeclareTouristTaxBodySchema, response: ActionResSchema } },
    controller.declareTouristTax.bind(controller),
  );

  fastify.post(
    '/:id/publish',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.publish.bind(controller),
  );

  fastify.post(
    '/:id/suspend',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.suspend.bind(controller),
  );

  fastify.post(
    '/:id/archive',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.archive.bind(controller),
  );

  fastify.get(
    '/mine',
    { schema: { tags: ['listings'], response: GetMyListingsResSchema } },
    controller.getMine.bind(controller),
  );

  fastify.get(
    '/:id',
    { schema: { tags: ['listings'], response: GetListingResSchema } },
    controller.get.bind(controller),
  );

  done();
};
