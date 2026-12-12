import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyOutsideStaysController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyOutsideStaysController';
import {
  CompleteOutsideStayBodySchema,
  GetChannelTouristTaxesResSchema,
  GetOutsideEarningsResSchema,
  GetOutsideStaysResSchema,
  GetTouristTaxToDeclareResSchema,
  OutsideEarningsQuerySchema,
  OutsideStayActionResSchema,
  RecordOutsideStayBodySchema,
  SetChannelTouristTaxBodySchema,
  TouristTaxToDeclareQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/outside-stays.routes.schema';

/**
 * Mounted at the root: the stays taken elsewhere (the outside-stays storm). A listing's host side reads them and records one by hand; its
 * host completes one and cancels one recorded by hand; a host says which channel collects the tourist tax, and reads what they earned
 * elsewhere and the tax they have to declare.
 */
export const outsideStaysRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyOutsideStaysController({ module: bookingModule });

  fastify.post(
    '/listings/:id/outside-stays',
    { schema: { tags: ['listings'], body: RecordOutsideStayBodySchema, response: OutsideStayActionResSchema } },
    controller.recordOutsideStay.bind(controller),
  );

  fastify.get(
    '/listings/:id/outside-stays',
    { schema: { tags: ['listings'], response: GetOutsideStaysResSchema } },
    controller.outsideStays.bind(controller),
  );

  fastify.put(
    '/outside-stays/:id',
    { schema: { tags: ['hosts'], body: CompleteOutsideStayBodySchema, response: OutsideStayActionResSchema } },
    controller.completeOutsideStay.bind(controller),
  );

  fastify.post(
    '/outside-stays/:id/cancel',
    { schema: { tags: ['hosts'], response: OutsideStayActionResSchema } },
    controller.cancelOutsideStay.bind(controller),
  );

  fastify.put(
    '/hosts/me/channels/:channel/tourist-tax',
    { schema: { tags: ['hosts'], body: SetChannelTouristTaxBodySchema, response: OutsideStayActionResSchema } },
    controller.setChannelTouristTax.bind(controller),
  );

  fastify.get(
    '/hosts/me/channels',
    { schema: { tags: ['hosts'], response: GetChannelTouristTaxesResSchema } },
    controller.channelTouristTaxes.bind(controller),
  );

  fastify.get(
    '/hosts/me/outside-earnings',
    { schema: { tags: ['hosts'], querystring: OutsideEarningsQuerySchema, response: GetOutsideEarningsResSchema } },
    controller.outsideEarnings.bind(controller),
  );

  fastify.get(
    '/hosts/me/tourist-tax-to-declare',
    {
      schema: {
        tags: ['hosts'],
        querystring: TouristTaxToDeclareQuerySchema,
        response: GetTouristTaxToDeclareResSchema,
      },
    },
    controller.touristTaxToDeclare.bind(controller),
  );

  done();
};
