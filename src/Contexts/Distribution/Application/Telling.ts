import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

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
 * not told (`gaveUp`) for the connection to note, its failures forgotten once the reaction has committed (`toldAsAsked`).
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

/** What a reaction tells the channel manager about a booking: the connection, the subject and the message. */
export interface Telling {
  connection: Connection;
  subject: 'reservation' | 'change' | 'cancellation';
  message: Parameters<typeof tell>[4];
}

/** What was told before the reaction's transaction opened: the message as it was told, as text, the outcome and when (ADR 205). */
export interface Told {
  message: string;
  outcome: TellingOutcome;
  at: string;
}

/**
 * Tells the channel manager, before the reaction's transaction opens (ADR 205), what the reaction reads it is to tell; nothing
 * (null) when there is nothing to tell. A channel manager that did not take it is a failed answer, and the reaction fails with it.
 */
export async function askTelling(
  telling: Telling | null,
  channelManager: IChannelManager,
  failures: ITellingFailures,
  at: Date,
  context: ExecutionContext,
): Promise<IResult<Told | null>> {
  if (!telling) return Result.ok(null);
  const { connection, subject, message } = telling;
  const outcome = await tell(channelManager, failures, connection, subject, message, at, context);
  if (outcome.isFailure()) return outcome;
  return Result.ok({ message: toldText(telling), outcome: outcome.data, at: at.toISOString() });
}

/** The message as the channel manager is told it: the message, the connection's status, and the room and rate it maps it to. */
function toldText({ connection, message }: Telling): string {
  return JSON.stringify({
    message,
    status: connection.status,
    mapping: connection.mappingOf(message.roomTypeId) ?? null,
  });
}

/**
 * The outcome the reaction notes, in its transaction, for what it reads it is to tell now: the outcome of the telling made before
 * the transaction, when it told the same message; a conflict when the connection changed since, and the fact is tried again from the
 * outbox. A booking given up has its failures forgotten once the reaction has committed.
 */
export function toldAsAsked(
  telling: Telling,
  answer: IResult<Told | null>,
  failures: ITellingFailures,
  context: ExecutionContext,
): IResult<{ outcome: TellingOutcome; at: Date }> {
  if (answer.isFailure()) return answer;
  if (answer.data === null || answer.data.message !== toldText(telling)) {
    return Result.fail(
      new ConcurrencyConflictException('Distribution', 'The connection changed while the channel manager was told', {
        bookingId: telling.message.bookingId,
      }),
    );
  }
  const { outcome, at } = answer.data;
  if (!outcome.told && outcome.reason === GAVE_UP) {
    const connectionId = telling.connection._id.value;
    const { bookingId } = telling.message;
    context.afterCommit(() => void failures.succeeded(connectionId, bookingId, telling.subject).catch(() => undefined));
  }
  return Result.ok({ outcome, at: new Date(at) });
}
