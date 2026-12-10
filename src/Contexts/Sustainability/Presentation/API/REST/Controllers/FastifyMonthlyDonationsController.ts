import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ChangeMonthlyDonationAmountCommandEvent } from '@Contexts/Sustainability/Application/Commands/ChangeMonthlyDonationAmount/ChangeMonthlyDonationAmountCommandEvent';
import { PledgeMonthlyDonationCommandEvent } from '@Contexts/Sustainability/Application/Commands/PledgeMonthlyDonation/PledgeMonthlyDonationCommandEvent';
import { StopMonthlyDonationCommandEvent } from '@Contexts/Sustainability/Application/Commands/StopMonthlyDonation/StopMonthlyDonationCommandEvent';
import { GetMonthlyDonationQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetMonthlyDonation/GetMonthlyDonationQueryHandler';
import { GetMyMonthlyDonationsQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetMyMonthlyDonations/GetMyMonthlyDonationsQueryHandler';

/** Monthly donations over HTTP (ADR 139), answered at once as a donation is; a refusal is named by its rule. */
export class FastifyMonthlyDonationsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Pledges a monthly donation: the result is `{ id }`; its first month is paid at the page the pledge then shows. */
  async pledgeMonthlyDonation(
    req: FastifyRequest<{ Body: { amount: number; public?: boolean; name?: string | null } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      PledgeMonthlyDonationCommandEvent.set({
        amount: req.body.amount,
        public: req.body.public ?? false,
        name: req.body.name ?? null,
      }),
    );
  }

  /** Stops a monthly donation: the result is `{ id }`. */
  async stopMonthlyDonation(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(StopMonthlyDonationCommandEvent.set({ monthlyDonationId: req.params.id }));
  }

  /** Changes a monthly donation's amount, from the next month on: the result is `{ id }`. */
  async changeMonthlyDonationAmount(
    req: FastifyRequest<{ Params: { id: string }; Body: { amount: number } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      ChangeMonthlyDonationAmountCommandEvent.set({ monthlyDonationId: req.params.id, amount: req.body.amount }),
    );
  }

  /** One monthly donation, read by its donor; to anyone else it does not exist. */
  async getMonthlyDonation(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetMonthlyDonationQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** The signed-in account's monthly donations, the most recently pledged first. */
  async listMyMonthlyDonations(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetMyMonthlyDonationsQueryHandler)
      .handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }
}
