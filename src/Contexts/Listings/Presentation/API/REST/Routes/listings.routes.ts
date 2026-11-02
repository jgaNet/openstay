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
  SetSeasonalPriceBodySchema,
  ClearSeasonalPricesBodySchema,
  SetSeasonalPricesBodySchema,
  SetDiscountsBodySchema,
  SetBookingWindowBodySchema,
  SetArrivalDaysBodySchema,
  GetNightlyPricesQuerySchema,
  GetNightlyPricesResSchema,
  DraftListingBodySchema,
  MoveListingToOrganisationBodySchema,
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

  fastify.post(
    '/listings/:id/seasonal-prices',
    { schema: { tags: ['listings'], body: SetSeasonalPriceBodySchema, response: ActionResSchema } },
    controller.setSeasonalPrice.bind(controller),
  );

  fastify.post(
    '/hosts/me/seasonal-prices',
    { schema: { tags: ['hosts'], body: SetSeasonalPricesBodySchema, response: ActionResSchema } },
    controller.setSeasonalPrices.bind(controller),
  );

  fastify.post(
    '/listings/:id/seasonal-prices/clear',
    { schema: { tags: ['listings'], body: ClearSeasonalPricesBodySchema, response: ActionResSchema } },
    controller.clearSeasonalPrices.bind(controller),
  );

  fastify.put(
    '/listings/:id/discounts',
    { schema: { tags: ['listings'], body: SetDiscountsBodySchema, response: ActionResSchema } },
    controller.setDiscounts.bind(controller),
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
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.publish.bind(controller),
  );

  fastify.post(
    '/listings/:id/suspend',
    { schema: { tags: ['listings'], response: ActionResSchema } },
    controller.suspend.bind(controller),
  );

  fastify.post(
    '/listings/:id/archive',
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
    '/listings/:id/prices',
    { schema: { tags: ['listings'], querystring: GetNightlyPricesQuerySchema, response: GetNightlyPricesResSchema } },
    controller.nightlyPrices.bind(controller),
  );

  fastify.get(
    '/listings/:id',
    { schema: { tags: ['listings'], response: GetListingResSchema } },
    controller.get.bind(controller),
  );

  done();
};
