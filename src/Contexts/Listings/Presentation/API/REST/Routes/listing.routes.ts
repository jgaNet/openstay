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
  LocationBodySchema,
  StayLimitsBodySchema,
  TouristTaxBodySchema,
  DiscountsBodySchema,
  BookingWindowBodySchema,
  ArrivalDaysBodySchema,
  SeasonalPriceBodySchema,
  BulkSeasonalPriceBodySchema,
  ClearSeasonalPricesBodySchema,
  NightlyPricesQuerySchema,
  NightlyPriceResSchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listing.routes.schema';

/** The listings' routes, with their full paths, mounted at the root like every other context's (the paths are the API). */
export const listingRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const listingController = new ListingController({ module: listingsModule });

  fastify.post(
    '/listings',
    { schema: { tags: ['listings'], body: DraftBodySchema, response: { 201: IdResSchema } } },
    listingController.draft.bind(listingController),
  );

  fastify.get(
    '/listings/mine',
    { schema: { tags: ['listings'], response: { 200: { type: 'array', items: ListingResSchema } } } },
    listingController.mine.bind(listingController),
  );

  fastify.get(
    '/listings/:id',
    { schema: { tags: ['listings'], response: { 200: ListingResSchema } } },
    listingController.get.bind(listingController),
  );

  fastify.put(
    '/listings/:id',
    { schema: { tags: ['listings'], body: DescribeBodySchema } },
    listingController.describe.bind(listingController),
  );

  fastify.put(
    '/listings/:id/stay-limits',
    { schema: { tags: ['listings'], body: StayLimitsBodySchema } },
    listingController.setStayLimits.bind(listingController),
  );

  fastify.post(
    '/listings/:id/seasonal-prices',
    { schema: { tags: ['listings'], body: SeasonalPriceBodySchema } },
    listingController.setSeasonalPrice.bind(listingController),
  );

  fastify.post(
    '/listings/:id/seasonal-prices/clear',
    { schema: { tags: ['listings'], body: ClearSeasonalPricesBodySchema } },
    listingController.clearSeasonalPrices.bind(listingController),
  );

  fastify.post(
    '/hosts/me/seasonal-prices',
    { schema: { tags: ['listings'], body: BulkSeasonalPriceBodySchema } },
    listingController.setSeasonalPrices.bind(listingController),
  );

  fastify.get(
    '/listings/:id/prices',
    {
      schema: {
        tags: ['listings'],
        querystring: NightlyPricesQuerySchema,
        response: { 200: { type: 'array', items: NightlyPriceResSchema } },
      },
    },
    listingController.nightlyPrices.bind(listingController),
  );

  fastify.put(
    '/listings/:id/location',
    { schema: { tags: ['listings'], body: LocationBodySchema } },
    listingController.locate.bind(listingController),
  );

  fastify.put(
    '/listings/:id/booking-mode',
    { schema: { tags: ['listings'], body: BookingModeBodySchema } },
    listingController.setBookingMode.bind(listingController),
  );

  fastify.put(
    '/listings/:id/discounts',
    { schema: { tags: ['listings'], body: DiscountsBodySchema } },
    listingController.setDiscounts.bind(listingController),
  );

  fastify.put(
    '/listings/:id/booking-window',
    { schema: { tags: ['listings'], body: BookingWindowBodySchema } },
    listingController.setBookingWindow.bind(listingController),
  );

  fastify.put(
    '/listings/:id/arrival-days',
    { schema: { tags: ['listings'], body: ArrivalDaysBodySchema } },
    listingController.setArrivalDays.bind(listingController),
  );

  fastify.put(
    '/listings/:id/tourist-tax',
    { schema: { tags: ['listings'], body: TouristTaxBodySchema } },
    listingController.declareTouristTax.bind(listingController),
  );

  fastify.put(
    '/listings/:id/amenities',
    { schema: { tags: ['listings'], body: AmenitiesBodySchema } },
    listingController.declareAmenities.bind(listingController),
  );

  fastify.put(
    '/listings/:id/house-rules',
    { schema: { tags: ['listings'], body: HouseRulesBodySchema } },
    listingController.declareHouseRules.bind(listingController),
  );

  fastify.post('/listings/:id/publish', {}, listingController.publish.bind(listingController));

  fastify.post('/listings/:id/suspend', {}, listingController.suspend.bind(listingController));

  fastify.post('/listings/:id/archive', {}, listingController.archive.bind(listingController));

  fastify.post(
    '/listings/:id/move-to-organisation',
    {
      schema: {
        tags: ['listings'],
        body: { type: 'object', required: ['organisationId'], properties: { organisationId: { type: 'string' } } },
      },
    },
    listingController.moveToOrganisation.bind(listingController),
  );

  done();
};
