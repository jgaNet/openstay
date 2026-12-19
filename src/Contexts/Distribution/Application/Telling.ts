import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IChannelManager, ReservationMessage } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { Connection, GAVE_UP, TellingOutcome } from '@Contexts/Distribution/Domain/Connection/Connection';
import { TellingPostponed } from '@Contexts/Distribution/Domain/Connection/ConnectionExceptions';
import { nextTellingAt, tellingDecision } from '@Contexts/Distribution/Domain/Connection/TellingRetries';

/** The currency a booking's amounts are in when its fact predates currencies: euros (ADR 86). */
export const DEFAULT_CURRENCY = 'EUR';

/**
 * Tells the channel manager one message about a booking of the connection, and answers what the connection is to note: told, or not told
 * with why (a connection not proven yet, a type not mapped, no channel manager configured). A channel manager that did not take it is a failed Result: the reaction
 * fails, the failure is noted beside the transaction (TellingFailures), and the fact is tried again from the outbox.
 *
 * A booking whose telling failed is told again later and later (ADR 183, TellingRetries): before its delay is past, it is not told and
 * the reaction fails (TellingPostponed), the fact waiting in the outbox; three days after its first failure, it is given up, and answers
 * not told (`gaveUp`) for the connection to note, once the reaction has committed, its failures forgotten.
 */
export async function tell(
  channelManager: IChannelManager,
  failures: ITellingFailures,
  connection: Connection,
  subject: 'reservation' | 'change' | 'cancellation',
  message: Omit<ReservationMessage, 'hotelCode' | 'channelRoomTypeId' | 'channelRateId'> & { roomTypeId: string },
  at: Date,
  context: ExecutionContext,
): Promise<IResult<TellingOutcome>> {
  // A pending connection's code is known to no property of the channel manager yet (ADR 162): nothing is told until it is proven.
  if (connection.status === 'pending') return Result.ok({ told: false, reason: 'notProven' });
  const mapping = connection.mappingOf(message.roomTypeId);
  if (!mapping) return Result.ok({ told: false, reason: 'notMapped' });

  const connectionId = connection._id.value;
  const failed = await failures.attemptsOf(connectionId, message.bookingId, subject);
  const decision = tellingDecision(failed, at);
  if (failed && decision === 'wait') {
    return Result.fail(new TellingPostponed(message.bookingId, nextTellingAt(failed).toISOString()));
  }
  if (failed && decision === 'giveUp') {
    context.logger?.warn(
      `Booking ${message.bookingId} given up after ${failed.attempts} failed tellings to the channel manager since ${failed.firstFailedAt}`,
      { traceId: context.traceId },
    );
    context.afterCommit(() => void failures.succeeded(connectionId, message.bookingId, subject).catch(() => undefined));
    return Result.ok({ told: false, reason: GAVE_UP });
  }

  const told = await channelManager.tell({
    status: message.status,
    bookingId: message.bookingId,
    checkIn: message.checkIn,
    checkOut: message.checkOut,
    total: message.total,
    currency: message.currency,
    hotelCode: connection.hotelCode,
    channelRoomTypeId: mapping.channelRoomTypeId,
    channelRateId: mapping.channelRateId,
  });
  if (told.isFailure()) {
    await failures.failed(connectionId, {
      bookingId: message.bookingId,
      subject,
      reason: told.error.message,
      at: at.toISOString(),
    });
    context.logger?.warn(`Booking ${message.bookingId} not told to the channel manager: ${told.error.message}`, {
      traceId: context.traceId,
    });
    return Result.fail(told.error);
  }
  await failures.succeeded(connectionId, message.bookingId, subject);
  return Result.ok(told.data === 'told' ? { told: true } : { told: false, reason: 'channelManagerNotConfigured' });
}
