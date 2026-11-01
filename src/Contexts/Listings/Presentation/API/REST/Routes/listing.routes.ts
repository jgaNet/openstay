import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyListingController';
import {
  GetListingResSchema,
  GetMyListingsResSchema,
  ListingCommandResSchema,
  ListingDescriptionBodySchema,
  ListingParamsSchema,
  BookingModeBodySchema,
  StayLimitsBodySchema,
  TouristTaxBodySchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listing.routes.schema';

export const listingRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyListingController({ module: listingsModule });
  const tags = ['listings'];
  const onListing = { tags, params: ListingParamsSchema, response: ListingCommandResSchema };

  fastify.post(
    '/',
    { schema: { tags, body: ListingDescriptionBodySchema, response: ListingCommandResSchema } },
    controller.draftListing.bind(controller),
  );
  fastify.put(
    '/:id',
    { schema: { ...onListing, body: ListingDescriptionBodySchema } },
    controller.describeListing.bind(controller),
  );
  fastify.post('/:id/publish', { schema: onListing }, controller.publishListing.bind(controller));
  fastify.post('/:id/suspend', { schema: onListing }, controller.suspendListing.bind(controller));
  fastify.post('/:id/archive', { schema: onListing }, controller.archiveListing.bind(controller));
  fastify.put(
    '/:id/stay-limits',
    { schema: { ...onListing, body: StayLimitsBodySchema } },
    controller.setStayLimits.bind(controller),
  );
  fastify.put(
    '/:id/tourist-tax',
    { schema: { ...onListing, body: TouristTaxBodySchema } },
    controller.declareTouristTax.bind(controller),
  );
  fastify.put(
    '/:id/booking-mode',
    { schema: { ...onListing, body: BookingModeBodySchema } },
    controller.setBookingMode.bind(controller),
  );
  fastify.get(
    '/mine',
    { schema: { tags, response: GetMyListingsResSchema } },
    controller.getMyListings.bind(controller),
  );
  fastify.get(
    '/:id',
    { schema: { tags, params: ListingParamsSchema, response: GetListingResSchema } },
    controller.getListing.bind(controller),
  );

  done();
};
