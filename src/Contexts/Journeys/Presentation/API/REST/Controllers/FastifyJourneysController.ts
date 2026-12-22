import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { AbandonJourneyCommandEvent } from '@Contexts/Journeys/Application/Commands/AbandonJourney/AbandonJourneyCommandEvent';
import { ChangeJourneyConstraintsCommandEvent } from '@Contexts/Journeys/Application/Commands/ChangeJourneyConstraints/ChangeJourneyConstraintsCommandEvent';
import { ChooseJourneyListingCommandEvent } from '@Contexts/Journeys/Application/Commands/ChooseJourneyListing/ChooseJourneyListingCommandEvent';
import { NoteJourneyQuoteCommandEvent } from '@Contexts/Journeys/Application/Commands/NoteJourneyQuote/NoteJourneyQuoteCommandEvent';
import { StartBookingJourneyCommandEvent } from '@Contexts/Journeys/Application/Commands/StartBookingJourney/StartBookingJourneyCommandEvent';
import { GetJourneyQueryHandler } from '@Contexts/Journeys/Application/Queries/GetJourney/GetJourneyQueryHandler';
import { GetMyJourneysQueryHandler } from '@Contexts/Journeys/Application/Queries/GetMyJourneys/GetMyJourneysQueryHandler';
import { JourneyConstraintsInput } from '@Contexts/Journeys/Domain/Journey/DTOs';

type Id = { Params: { id: string } };

/**
 * Journeys over HTTP (ADR 195). A command is answered 202 with its operation, as request 1 says, and a caller nobody signed in is
 * refused 401 by the transport; a read is answered at once, a journey that is not the caller's a 404 as one that is not there.
 */
export class FastifyJourneysController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async startBookingJourney(req: FastifyRequest<{ Body: JourneyConstraintsInput | undefined }>, reply: FastifyReply) {
    const { place, dates, party, budget } = req.body ?? {};
    return reply.acceptCommand(StartBookingJourneyCommandEvent.set({ place, dates, party, budget }));
  }

  async changeJourneyConstraints(
    req: FastifyRequest<Id & { Body: JourneyConstraintsInput | undefined }>,
    reply: FastifyReply,
  ) {
    const { place, dates, party, budget } = req.body ?? {};
    return reply.acceptCommand(
      ChangeJourneyConstraintsCommandEvent.set({ journeyId: req.params.id, changes: { place, dates, party, budget } }),
    );
  }

  async chooseJourneyListing(req: FastifyRequest<Id & { Body: { listingId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      ChooseJourneyListingCommandEvent.set({ journeyId: req.params.id, listingId: req.body.listingId }),
    );
  }

  async noteJourneyQuote(req: FastifyRequest<Id & { Body: { quoteId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      NoteJourneyQuoteCommandEvent.set({ journeyId: req.params.id, quoteId: req.body.quoteId }),
    );
  }

  async abandonJourney(req: FastifyRequest<Id>, reply: FastifyReply) {
    return reply.acceptCommand(AbandonJourneyCommandEvent.set({ journeyId: req.params.id }));
  }

  async getJourney(req: FastifyRequest<Id>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetJourneyQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  async listMyJourneys(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetMyJourneysQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return this.#refuse(reply, result.error.type, result.error.message);
    return result.data;
  }

  #refuse(reply: FastifyReply, type: string, message: string) {
    const status = type === 'NotFound' ? 404 : type === 'NotAllowed' ? 401 : 400;
    return reply.code(status).send({ error: type, message });
  }
}
