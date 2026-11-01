import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyListingController';
import {
  AcceptedResSchema,
  ListingBodySchema,
  BookingModeBodySchema,
  StayLimitsBodySchema,
  TouristTaxBodySchema,
  AmenitiesBodySchema,
  HouseRulesBodySchema,
  ListingParamsSchema,
  ListingResSchema,
  MyListingsResSchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';

/** The listings under /v1/listings: changes are commands answered 202, reads are queries answered at once. */
export const listingRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyListingController({ module: listingsModule });

  fastify.post(
    '/',
    { schema: { tags: ['listings'], body: ListingBodySchema, response: AcceptedResSchema } },
    controller.draft.bind(controller),
  );

  fastify.get(
    '/mine',
    { schema: { tags: ['listings'], response: MyListingsResSchema } },
    controller.mine.bind(controller),
  );

  fastify.get(
    '/:id',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: ListingResSchema } },
    controller.get.bind(controller),
  );

  fastify.put(
    '/:id',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: ListingBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.describe.bind(controller),
  );

  fastify.post(
    '/:id/publish',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.publish.bind(controller),
  );

  fastify.post(
    '/:id/suspend',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.suspend.bind(controller),
  );

  fastify.put(
    '/:id/stay-limits',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: StayLimitsBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setStayLimits.bind(controller),
  );

  fastify.put(
    '/:id/tourist-tax',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: TouristTaxBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.declareTouristTax.bind(controller),
  );

  fastify.put(
    '/:id/booking-mode',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: BookingModeBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setBookingMode.bind(controller),
  );

  fastify.put(
    '/:id/amenities',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: AmenitiesBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.declareAmenities.bind(controller),
  );

  fastify.put(
    '/:id/house-rules',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: HouseRulesBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.declareHouseRules.bind(controller),
  );

  fastify.post(
    '/:id/archive',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.archive.bind(controller),
  );

  done();
};
