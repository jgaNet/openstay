import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';
import { FastifyReply, FastifyRequest } from 'fastify';

import { GetBookingRefundsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingRefunds/GetBookingRefundsQueryHandler';
import { GetRefundPreviewQueryHandler } from '@Contexts/Payments/Application/Queries/GetRefundPreview/GetRefundPreviewQueryHandler';
import { GetBookingPaymentQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingPayment/GetBookingPaymentQueryHandler';
import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';
import { SendTransferProofCommandEvent } from '@Contexts/Payments/Application/Commands/SendTransferProof/SendTransferProofCommandEvent';
import { ConfirmTransferCommandEvent } from '@Contexts/Payments/Application/Commands/ConfirmTransfer/ConfirmTransferCommandEvent';
import { ContestTransferCommandEvent } from '@Contexts/Payments/Application/Commands/ContestTransfer/ContestTransferCommandEvent';
import { GetTransferProofQueryHandler } from '@Contexts/Payments/Application/Queries/GetTransferProof/GetTransferProofQueryHandler';

/** The traveller's payment and the host's refunds over HTTP: asked for at once and followed at their operation (ADR 32, ADR 36). */
export class FastifyPaymentController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /**
   * Accepted at once; the provider's payment id and the page to pay on are the operation's result. The traveller who made the
   * booking is checked by the domain when the operation runs; a caller nobody signed in is a 401.
   */
  /** The body is optional: `{ approvalId }` from a channel that requires an approval (ADR 100, ADR 112); the web sends none. */
  async pay(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(PayBookingCommandEvent.set({ bookingId: req.params.id, approvalId }));
  }

  /**
   * Accepted at once. Whether the caller may declare the booking paid is the domain's to decide when the operation runs (ADR 40).
   */
  /** The body is optional: `{ approvalId }` from a channel that requires an approval (ADR 100); the web sends none. */
  async declarePaid(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(DeclarePaidDirectlyCommandEvent.set({ bookingId: req.params.id, approvalId }));
  }

  /** The payment of a booking as its parties read it, with the digest an approval binds; 404 for a booking the caller may not read. */
  async payment(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingPaymentQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotFound' ? 404 : 400;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  /**
   * Accepted at once; the refund's id is the operation's result. Whether the caller may refund the booking, and whether the refunds
   * would be more than was paid, are the domain's to decide when the operation runs (ADR 36).
   */
  async refund(
    req: FastifyRequest<{ Params: { id: string }; Body: { amount: number; reason: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      RefundBookingCommandEvent.set({
        bookingId: req.params.id,
        amount: req.body.amount,
        reason: req.body.reason,
        approvalId: req.body.approvalId,
      }),
    );
  }

  /**
   * The intention of a refund, for whoever may refund (ADR 100): answered at once, or refused as the refund would be — 403 for a
   * caller who may not refund, 400 for an amount the payment does not take, named by the rule.
   */
  async refundPreview(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { amount: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetRefundPreviewQueryHandler)
      .handle({ bookingId: req.params.id, amount: req.query.amount }, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotAllowed' ? 403 : 400;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  /** The booking's refunds, oldest first, for the traveller, the host and a member of the listing's organisation (ADR 36). */
  async refunds(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingRefundsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A refused read is 404 for a booking the caller may not read, as Booking answers it; any other refusal is a 400. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotFound' ? 404 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }

  /**
   * The file is the body, and its name the query: the domain checks who sends it, the name, the size and the type read from the bytes
   * when the operation runs. It is answered when it has run, `{ id, type, size }`, or with the refusal, named by its rule (feature 73).
   */
  async sendTransferProof(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { name: string }; Body: Buffer | undefined }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      SendTransferProofCommandEvent.set({
        bookingId: req.params.id,
        name: req.query.name,
        bytes: new Uint8Array(req.body ?? []),
      }),
      { status: 201 },
    );
  }

  /** The proof's bytes as sent, with its type; to anyone who may not download it, and while there is none, a 404 (feature 73). */
  async transferProof(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetTransferProofQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return reply.type(result.data.type).send(Buffer.from(result.data.bytes));
  }

  /** Accepted at once. Whether the caller may confirm the transfer, and whether one waits, are decided when it runs (feature 73). */
  /** The body is optional: `{ approvalId }` from a channel that requires an approval (ADR 100); the web sends none. */
  async confirmTransfer(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(ConfirmTransferCommandEvent.set({ bookingId: req.params.id, approvalId }));
  }

  /** Accepted at once. Whether the caller may contest the transfer, the reason, and whether one waits are decided when it runs. */
  async contestTransfer(
    req: FastifyRequest<{ Params: { id: string }; Body: { reason: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(ContestTransferCommandEvent.set({ bookingId: req.params.id, reason: req.body.reason }));
  }
}

/** The shape of an optional `{ approvalId }` body (ADR 100): the id, undefined when no body or none was sent, INVALID otherwise. */
const INVALID = Symbol('invalid body');
function optionalApprovalId(body: unknown): string | undefined | typeof INVALID {
  if (body === undefined || body === null || body === '') return undefined;
  if (typeof body !== 'object') return INVALID;
  const approvalId = (body as { approvalId?: unknown }).approvalId;
  if (approvalId === undefined) return undefined;
  return typeof approvalId === 'string' ? approvalId : INVALID;
}
