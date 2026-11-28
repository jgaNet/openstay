import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyQuoteController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyQuoteController';
import {
  GetMyQuotesResSchema,
  GetQuoteResSchema,
  GetStayPriceResSchema,
  QuoteBodySchema,
  QuoteStayResSchema,
  StayPriceQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/quotes.routes.schema';

/** Mounted at the root: a traveller asks for a quote of a stay, and reads the quote they were given, at the paths below. */
export const quoteRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyQuoteController({ module: bookingModule });

  fastify.post(
    '/quotes',
    { schema: { tags: ['quotes'], body: QuoteBodySchema, response: QuoteStayResSchema } },
    controller.askForQuote.bind(controller),
  );

  fastify.get(
    '/listings/:id/price',
    { schema: { tags: ['listings'], querystring: StayPriceQuerySchema, response: GetStayPriceResSchema } },
    controller.price.bind(controller),
  );

  fastify.get(
    '/quotes/mine',
    { schema: { tags: ['quotes'], response: GetMyQuotesResSchema } },
    controller.listMine.bind(controller),
  );

  fastify.get(
    '/quotes/:id',
    {
      schema: {
        tags: ['quotes'],
        querystring: { type: 'object', properties: { display: { type: 'string' } } },
        response: GetQuoteResSchema,
      },
    },
    controller.getQuote.bind(controller),
  );

  done();
};
