import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/ListingController';
import {
  AmenitiesBodySchema,
  DescribeBodySchema,
  DraftBodySchema,
  IdResSchema,
  ListingResSchema,
  BookingModeBodySchema,
  HouseRulesBodySchema,
  StayLimitsBodySchema,
  TouristTaxBodySchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listing.routes.schema';

export const listingRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const listingController = new ListingController({ module: listingsModule });

  fastify.post(
    '/',
    { schema: { tags: ['listings'], body: DraftBodySchema, response: { 201: IdResSchema } } },
    listingController.draft.bind(listingController),
  );

  fastify.get(
    '/mine',
    { schema: { tags: ['listings'], response: { 200: { type: 'array', items: ListingResSchema } } } },
    listingController.mine.bind(listingController),
  );

  fastify.get(
    '/:id',
    { schema: { tags: ['listings'], response: { 200: ListingResSchema } } },
    listingController.get.bind(listingController),
  );

  fastify.put(
    '/:id',
    { schema: { tags: ['listings'], body: DescribeBodySchema } },
    listingController.describe.bind(listingController),
  );

  fastify.put(
    '/:id/stay-limits',
    { schema: { tags: ['listings'], body: StayLimitsBodySchema } },
    listingController.setStayLimits.bind(listingController),
  );

  fastify.put(
    '/:id/booking-mode',
    { schema: { tags: ['listings'], body: BookingModeBodySchema } },
    listingController.setBookingMode.bind(listingController),
  );

  fastify.put(
    '/:id/tourist-tax',
    { schema: { tags: ['listings'], body: TouristTaxBodySchema } },
    listingController.declareTouristTax.bind(listingController),
  );

  fastify.put(
    '/:id/amenities',
    { schema: { tags: ['listings'], body: AmenitiesBodySchema } },
    listingController.declareAmenities.bind(listingController),
  );

  fastify.put(
    '/:id/house-rules',
    { schema: { tags: ['listings'], body: HouseRulesBodySchema } },
    listingController.declareHouseRules.bind(listingController),
  );

  fastify.post('/:id/publish', {}, listingController.publish.bind(listingController));

  fastify.post('/:id/suspend', {}, listingController.suspend.bind(listingController));

  fastify.post('/:id/archive', {}, listingController.archive.bind(listingController));

  done();
};
