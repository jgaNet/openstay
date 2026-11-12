import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { DonateCommandEvent } from '@Contexts/Sustainability/Application/Commands/Donate/DonateCommandEvent';
import { GetDonationQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetDonation/GetDonationQueryHandler';
import { GetMyDonationsQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetMyDonations/GetMyDonationsQueryHandler';
import { GetDonorsQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetDonors/GetDonorsQueryHandler';

/** Donations over HTTP (request 80). A donation is answered as request 1 says; a refusal is named by its rule. */
export class FastifyDonationsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Gives a donation: the operation's result is `{ id }`. */
  async donate(
    req: FastifyRequest<{
      Body: { amount: number; bookingId?: string | null; public?: boolean; name?: string | null };
    }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      DonateCommandEvent.set({
        amount: req.body.amount,
        bookingId: req.body.bookingId ?? null,
        public: req.body.public ?? false,
        name: req.body.name ?? null,
      }),
    );
  }

  /** One donation, read by its donor; to anyone else it does not exist. */
  async getDonation(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetDonationQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** The signed-in account's donations, the most recent first. */
  async listMyDonations(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetMyDonationsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }

  /** A month's public donors, anyone may read them; a month that is not YYYY-MM is 400, with the reason the domain gave (request 81). */
  async listDonors(req: FastifyRequest<{ Querystring: { month: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetDonorsQueryHandler)
      .handle({ month: req.query.month }, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
  }
}
