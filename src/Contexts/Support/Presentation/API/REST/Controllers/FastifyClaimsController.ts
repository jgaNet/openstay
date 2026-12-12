import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { AnswerClaimCommandEvent } from '@Contexts/Support/Application/Commands/AnswerClaim/AnswerClaimCommandEvent';
import { DecideClaimCommandEvent } from '@Contexts/Support/Application/Commands/DecideClaim/DecideClaimCommandEvent';
import { OpenClaimCommandEvent } from '@Contexts/Support/Application/Commands/OpenClaim/OpenClaimCommandEvent';
import { OpenDamageClaimCommandEvent } from '@Contexts/Support/Application/Commands/OpenDamageClaim/OpenDamageClaimCommandEvent';
import { GetBookingClaimsQueryHandler } from '@Contexts/Support/Application/Queries/GetBookingClaims/GetBookingClaimsQueryHandler';
import { GetClaimQueryHandler } from '@Contexts/Support/Application/Queries/GetClaim/GetClaimQueryHandler';
import { GetClaimsToDecideQueryHandler } from '@Contexts/Support/Application/Queries/GetClaimsToDecide/GetClaimsToDecideQueryHandler';

/** Claims over HTTP: a stay's claims, a claim, its answer and its decision (request 71). Each command is answered as request 1 says. */
export class FastifyClaimsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Opens a claim on the booking: the operation's result is `{ id }`, a refusal is named by its rule. */
  async open(
    req: FastifyRequest<{ Params: { id: string }; Body: { amount: number; description: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      OpenClaimCommandEvent.set({
        bookingId: req.params.id,
        amount: req.body.amount,
        description: req.body.description,
      }),
    );
  }

  /** The host side claims a damage against the deposit the booking holds (the event-venues storm), answered as a claim is. */
  async openDamageClaim(
    req: FastifyRequest<{ Params: { id: string }; Body: { amount: number; description: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      OpenDamageClaimCommandEvent.set({
        bookingId: req.params.id,
        amount: req.body.amount,
        description: req.body.description,
      }),
    );
  }

  /** The other side answers the claim, once: `{ id }` once it is done. */
  async answer(req: FastifyRequest<{ Params: { id: string }; Body: { text: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(AnswerClaimCommandEvent.set({ claimId: req.params.id, text: req.body.text }));
  }

  /** An administrator decides the claim, once: `{ id, status }` once it is done. */
  async decide(
    req: FastifyRequest<{ Params: { id: string }; Body: { outcome: string; note: string; amount?: number | null } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      DecideClaimCommandEvent.set({
        claimId: req.params.id,
        outcome: req.body.outcome,
        note: req.body.note,
        amount: req.body.amount ?? null,
      }),
    );
  }

  /** A booking's claims, oldest first, for whoever reads the booking and the administrators. */
  async listForBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetBookingClaimsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  /** One claim, read by its traveller, its host side and the administrators. */
  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetClaimQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  /** The claims waiting for an administrator, the oldest first. */
  async listToDecide(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetClaimsToDecideQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  #status(type: string): number {
    return type === 'NotAllowed' ? 403 : type === 'NotFound' ? 404 : 400;
  }
}
