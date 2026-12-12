import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { AcceptBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandEvent';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';
import { ChangeBookingDatesCommandEvent } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandEvent';
import { ConfirmArrivalCommandEvent } from '@Contexts/Booking/Application/Commands/ConfirmArrival/ConfirmArrivalCommandEvent';
import { GetArrivalInstructionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetArrivalInstructions/GetArrivalInstructionsQueryHandler';
import { DeclineBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandEvent';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetBookingConditionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingConditions/GetBookingConditionsQueryHandler';
import { GetDateChangePreviewQueryHandler } from '@Contexts/Booking/Application/Queries/GetDateChangePreview/GetDateChangePreviewQueryHandler';
import { GetBookingHistoryQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingHistory/GetBookingHistoryQueryHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';

export class FastifyBookingController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /**
   * Accepted at once; the booking's id is the operation's result. The `Idempotency-Key` header, when sent, goes with
   * the command as it came: whether it is a key is the domain's to say. A caller nobody signed in is a 401.
   */
  async book(
    req: FastifyRequest<{
      Body: { quoteId: string; approvalId?: string; introduction?: string; source?: string; eventType?: string };
    }>,
    reply: FastifyReply,
  ) {
    const key = req.headers['idempotency-key'];
    return reply.acceptCommand(
      BookStayCommandEvent.set({
        quoteId: req.body.quoteId,
        idempotencyKey: Array.isArray(key) ? key.join(',') : key,
        approvalId: req.body.approvalId,
        introduction: req.body.introduction,
        source: req.body.source,
        eventType: req.body.eventType,
      }),
    );
  }

  /** Accepted at once: the host of the listing is checked by the domain when the operation runs. */
  /** The body is optional, as the cancellation's: `{ approvalId }` from a channel that requires one (ADR 100); the web sends none. */
  async accept(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(AcceptBookingRequestCommandEvent.set({ bookingId: req.params.id, approvalId }));
  }

  /** Accepted at once: the host of the listing is checked by the domain when the operation runs. */
  async decline(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(DeclineBookingRequestCommandEvent.set({ bookingId: req.params.id }));
  }

  /** Accepted at once: the traveller who made the booking or the host of its listing is checked by the domain when the operation runs. */
  /**
   * The body is optional: a channel that requires an approval sends `{ approvalId }` (ADR 100); the web sends none. Its shape is
   * checked here, since a body schema would refuse the absence of one: anything but an object with a string is a 400.
   */
  async cancel(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const approvalId = optionalApprovalId(req.body);
    if (approvalId === INVALID)
      return reply.code(400).send({ message: 'The body, when sent, is { approvalId: string }' });
    return reply.acceptCommand(CancelBookingCommandEvent.set({ bookingId: req.params.id, approvalId }));
  }

  /**
   * Accepted at once: the traveller who made the booking is checked by the domain, and the new stay is priced and given there. The
   * body carries the person's approval when a channel requires one (ADR 100); the web sends none.
   */
  async changeDates(
    req: FastifyRequest<{ Params: { id: string }; Body: { checkIn: string; checkOut: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ChangeBookingDatesCommandEvent.set({
        bookingId: req.params.id,
        checkIn: req.body.checkIn,
        checkOut: req.body.checkOut,
        approvalId: req.body.approvalId,
      }),
    );
  }

  /**
   * The intention of a change of dates, for the traveller who made the booking (ADR 100): what the booking would become and the
   * digest an approval binds to. A booking that is not theirs is a 404; what the change would refuse is a 400 under the rule's name.
   */
  async changeDatesPreview(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { checkIn: string; checkOut: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetDateChangePreviewQueryHandler)
      .handle(
        { bookingId: req.params.id, checkIn: req.query.checkIn, checkOut: req.query.checkOut },
        req.executionContext,
      );
    if (result.isFailure()) {
      if (result.error.type === 'NotFound') return reply.code(404).send({ message: result.error.message });
      return reply.code(400).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }

  /** The traveller who made the booking and its listing's host read it; to anyone else it is a 404. */
  async getBooking(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** The traveller who made the booking and its listing's host read its history, oldest first; to anyone else it is a 404. */
  async getHistory(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingHistoryQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** The traveller who made the booking confirms its arrival, from the check-in day on: the outcome is the operation's. */
  async confirmArrival(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ConfirmArrivalCommandEvent.set({ bookingId: req.params.id }));
  }

  /**
   * The host side reads a stay's arrival instructions at any time; its traveller once it is paid, from the day before the arrival
   * (403 ArrivalInstructionsNotYet before); to anyone else it is a 404.
   */
  async getArrivalInstructions(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetArrivalInstructionsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    if (result.isFailure() && result.error.type === 'ArrivalInstructionsNotYet') {
      return reply.code(403).send({ error: result.error.type, message: result.error.message });
    }
    return this.#answer(result, reply);
  }

  /** The traveller who made the booking, its listing's host and the members of its organisation read every version of its conditions; to anyone else it is a 404. */
  async getConditions(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingConditionsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  async mine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyBookingsQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  async ofListing(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetListingBookingsQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    }
    return result.data;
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
