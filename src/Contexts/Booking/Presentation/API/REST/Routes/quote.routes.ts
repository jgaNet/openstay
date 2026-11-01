import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { QuoteController } from '@Contexts/Booking/Presentation/API/REST/Controllers/QuoteController';
import {
  QuoteBodySchema,
  QuoteIdResSchema,
  QuoteResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/quote.routes.schema';

export const quoteRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const quoteController = new QuoteController({ module: bookingModule });

  fastify.post(
    '/quotes',
    { schema: { tags: ['booking'], body: QuoteBodySchema, response: { 201: QuoteIdResSchema } } },
    quoteController.quote.bind(quoteController),
  );

  fastify.get(
    '/quotes/:id',
    { schema: { tags: ['booking'], response: { 200: QuoteResSchema } } },
    quoteController.get.bind(quoteController),
  );

  done();
};
