import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyQuoteController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyQuoteController';
import {
  GetQuoteResSchema,
  QuoteBodySchema,
  QuoteCommandResSchema,
  QuoteParamsSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/quote.routes.schema';

/** Mounted at the root with Booking's other routes (storm quote). */
export const quoteRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyQuoteController({ module: bookingModule });
  const tags = ['booking'];

  fastify.post(
    '/quotes',
    { schema: { tags, body: QuoteBodySchema, response: QuoteCommandResSchema } },
    controller.quoteStay.bind(controller),
  );
  fastify.get(
    '/quotes/:id',
    { schema: { tags, params: QuoteParamsSchema, response: GetQuoteResSchema } },
    controller.getQuote.bind(controller),
  );

  done();
};
