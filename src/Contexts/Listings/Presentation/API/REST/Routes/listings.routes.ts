import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyListingController';
import {
  AcceptedResSchema,
  DiscountsBodySchema,
  BookingWindowBodySchema,
  ArrivalDaysBodySchema,
  ListingBodySchema,
  BookingModeBodySchema,
  LocationBodySchema,
  PricesQuerySchema,
  PricesResSchema,
  SeasonalPriceBodySchema,
  SeasonalPricesInListingsBodySchema,
  SeasonRangeBodySchema,
  StayLimitsBodySchema,
  TouristTaxBodySchema,
  AmenitiesBodySchema,
  HouseRulesBodySchema,
  ListingParamsSchema,
  MoveToOrganisationBodySchema,
  ListingResSchema,
  MyListingsResSchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';

/** The listings under /v1/listings: changes are commands answered 202, reads are queries answered at once. Paths are whole, as Booking's are. */
export const listingRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyListingController({ module: listingsModule });

  fastify.post(
    '/listings',
    { schema: { tags: ['listings'], body: ListingBodySchema, response: AcceptedResSchema } },
    controller.draft.bind(controller),
  );

  fastify.get(
    '/listings/mine',
    { schema: { tags: ['listings'], response: MyListingsResSchema } },
    controller.mine.bind(controller),
  );

  fastify.get(
    '/listings/:id',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: ListingResSchema } },
    controller.get.bind(controller),
  );

  fastify.put(
    '/listings/:id',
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
    '/listings/:id/publish',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.publish.bind(controller),
  );

  fastify.post(
    '/listings/:id/suspend',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.suspend.bind(controller),
  );

  fastify.put(
    '/listings/:id/stay-limits',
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
    '/listings/:id/tourist-tax',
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
    '/listings/:id/location',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: LocationBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.locate.bind(controller),
  );

  fastify.post(
    '/listings/:id/move-to-organisation',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: MoveToOrganisationBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.moveToOrganisation.bind(controller),
  );

  fastify.post(
    '/hosts/me/seasonal-prices',
    {
      schema: {
        tags: ['hosts'],
        body: SeasonalPricesInListingsBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setSeasonalPriceInListings.bind(controller),
  );

  fastify.post(
    '/listings/:id/seasonal-prices',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: SeasonalPriceBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setSeasonalPrice.bind(controller),
  );

  fastify.post(
    '/listings/:id/seasonal-prices/clear',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: SeasonRangeBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.clearSeasonalPrices.bind(controller),
  );

  fastify.get(
    '/listings/:id/prices',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        querystring: PricesQuerySchema,
        response: PricesResSchema,
      },
    },
    controller.prices.bind(controller),
  );

  fastify.put(
    '/listings/:id/booking-mode',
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
    '/listings/:id/arrival-days',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: ArrivalDaysBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setArrivalDays.bind(controller),
  );

  fastify.put(
    '/listings/:id/booking-window',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: BookingWindowBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setBookingWindow.bind(controller),
  );

  fastify.put(
    '/listings/:id/discounts',
    {
      schema: {
        tags: ['listings'],
        params: ListingParamsSchema,
        body: DiscountsBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.setDiscounts.bind(controller),
  );

  fastify.put(
    '/listings/:id/amenities',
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
    '/listings/:id/house-rules',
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
    '/listings/:id/favourite',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.favourite.bind(controller),
  );

  fastify.post(
    '/listings/:id/unfavourite',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.unfavourite.bind(controller),
  );

  fastify.post(
    '/listings/:id/archive',
    { schema: { tags: ['listings'], params: ListingParamsSchema, response: AcceptedResSchema } },
    controller.archive.bind(controller),
  );

  done();
};
