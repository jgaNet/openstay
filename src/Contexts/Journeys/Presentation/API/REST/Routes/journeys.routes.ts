import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyJourneysController } from '@Contexts/Journeys/Presentation/API/REST/Controllers/FastifyJourneysController';
import {
  ChangeJourneyConstraintsBodySchema,
  ChooseJourneyListingBodySchema,
  GetJourneyResSchema,
  JourneyParamsSchema,
  ListJourneysResSchema,
  NoteJourneyQuoteBodySchema,
  StartBookingJourneyBodySchema,
} from '@Contexts/Journeys/Presentation/API/REST/Routes/journeys.routes.schema';

/** Mounted at the root, with the full path, and only when the JOURNEYS switch is on (ADR 196): a person's journeys (ADR 195). */
export const journeyRoutes = function (
  fastify: FastifyInstance,
  { journeysModule }: { journeysModule: Module },
  done: () => void,
) {
  const journeys = new FastifyJourneysController({ module: journeysModule });
  const tags = ['journeys'];

  fastify.post(
    '/journeys',
    { schema: { tags, body: StartBookingJourneyBodySchema } },
    journeys.startBookingJourney.bind(journeys),
  );
  fastify.get(
    '/journeys/mine',
    { schema: { tags, response: ListJourneysResSchema } },
    journeys.listMyJourneys.bind(journeys),
  );
  fastify.get(
    '/journeys/:id',
    { schema: { tags, params: JourneyParamsSchema, response: GetJourneyResSchema } },
    journeys.getJourney.bind(journeys),
  );
  fastify.patch(
    '/journeys/:id/constraints',
    { schema: { tags, params: JourneyParamsSchema, body: ChangeJourneyConstraintsBodySchema } },
    journeys.changeJourneyConstraints.bind(journeys),
  );
  fastify.post(
    '/journeys/:id/choose',
    { schema: { tags, params: JourneyParamsSchema, body: ChooseJourneyListingBodySchema } },
    journeys.chooseJourneyListing.bind(journeys),
  );
  fastify.post(
    '/journeys/:id/note-quote',
    { schema: { tags, params: JourneyParamsSchema, body: NoteJourneyQuoteBodySchema } },
    journeys.noteJourneyQuote.bind(journeys),
  );
  fastify.post(
    '/journeys/:id/abandon',
    { schema: { tags, params: JourneyParamsSchema } },
    journeys.abandonJourney.bind(journeys),
  );

  done();
};
