import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyRequest } from 'fastify';
import { statusOf, visibleBooking } from './bookings';
import { all, Database, one, Row, run, transaction } from './db';
import { iso } from './dates';
import { bodyOf, Caller, forbidden, integer, notAllowed, notFound, Refused, signedIn, string } from './http';
import {
  addRefund,
  issueReceipt,
  lapseIfOverdue,
  moved,
  openPayment,
  paymentOf,
  refundCancellation,
  refundsTotal,
} from './money';
import { payoutEvent } from './payouts';
import { Json, PaymentProvider, signedBy } from './provider';

export interface PaymentSettings {
  provider: PaymentProvider;
  webhookSecret: string | undefined;
  /** Wakes the work nobody asks for (request 30), after something it acts on was recorded. */
  wake: () => void;
}

/** A webhook, as the provider sends it (request 26). */
export interface ProviderEvent {
  id: string;
  type: string;
  created: number;
  data: Json;
}

const ACCOUNT_STATUSES = ['pending', 'enabled', 'disabled'];

/** The provider could not do what was asked: refused when there is none (request 26), unavailable otherwise. */
export const unavailable = (provider: PaymentProvider) =>
  provider.configured ? new Refused(503, 'provider-unavailable') : new Refused(409, 'no-payment-provider');

export const host = async (db: Database, request: FastifyRequest): Promise<Caller> => {
  const caller = await signedIn(db, request);
  if (!caller.roles.includes('host')) throw forbidden('not-a-host');
  return caller;
};

const presentAccount = (row: Row) => ({ id: row.id, status: row.status, onboardingUrl: row.onboarding_url });

/**
 * What a valid webhook changes, in the transaction that records it as handled: each event is handled
 * once, whatever how often it comes. An event about something OpenStay does not know changes nothing.
 */
async function handle(db: Database, event: ProviderEvent) {
  const data = event.data;
  if (event.type.startsWith('payment.')) await paymentEvent(db, event);
  if (event.type.startsWith('refund.')) await refundEvent(db, event);
  if (event.type.startsWith('payout.')) await payoutEvent(db, event.type, event.data);
  if (event.type.startsWith('dispute.')) await disputeEvent(db, event);
  if (event.type === 'account.updated') {
    const status = String(data.status);
    if (!ACCOUNT_STATUSES.includes(status)) return;
    // Only the provider changes an account's status; an older word than the one kept changes nothing.
    await run(
      db,
      `UPDATE payout_accounts SET status = ?, status_since = ? WHERE (provider_id = ? OR (provider_id IS NULL AND host_id = ?))
         AND status_since <= ?`,
      status,
      event.created,
      String(data.id),
      String(data.reference),
      event.created,
    );
  }
}

/**
 * A payment's word (requests 27 to 29). A payment only moves forward: asked for, then waiting for the
 * traveller's action, then succeeded or failed, and a success is final; a word that would move it back
 * changes nothing, whatever order the words came in.
 */
async function paymentEvent(db: Database, event: ProviderEvent) {
  const data = event.data;
  const id = String(data.id);
  let payment = await one(db, 'SELECT * FROM payments WHERE id = ?', id);
  if (!payment) {
    // One OpenStay asked for, whose answer it did not keep yet: known by its reference, the booking.
    const booking = await one(db, 'SELECT id FROM bookings WHERE id = ?', String(data.reference));
    if (!booking || typeof data.amount !== 'number') return;
    await run(
      db,
      `INSERT INTO payments (id, booking_id, amount, status, created_at) VALUES (?, ?, ?, 'requires_payment', ?)`,
      id,
      String(booking.id),
      data.amount,
      Date.now(),
    );
    payment = (await one(db, 'SELECT * FROM payments WHERE id = ?', id))!;
  }
  const status = String(payment.status);
  if (event.type === 'payment.requires_action' && status === 'requires_payment')
    await run(
      db,
      `UPDATE payments SET status = 'requires_action', action_url = ? WHERE id = ?`,
      String(data.actionUrl ?? ''),
      id,
    );
  if (event.type === 'payment.failed' && status !== 'succeeded' && status !== 'failed')
    await run(db, `UPDATE payments SET status = 'failed' WHERE id = ?`, id);
  if (event.type === 'payment.succeeded' && status !== 'succeeded') {
    const fee = Number(data.fee ?? 0);
    await run(db, `UPDATE payments SET status = 'succeeded', fee = ? WHERE id = ?`, fee, id);
    await paymentSucceeded(db, { ...payment, fee });
  }
}

/**
 * The booking's payment is paid when the provider says its payment succeeded, and not before (request
 * 27). A booking unpaid past its deadline has lapsed first (request 30), and a payment that comes too
 * late, or a second payment of a booking already paid, is refunded in full; a booking cancelled while
 * its payment was under way owes the cancellation's refund now (request 31).
 */
async function paymentSucceeded(db: Database, payment: Row) {
  const now = Date.now();
  const bookingId = String(payment.booking_id);
  await lapseIfOverdue(db, bookingId, now);
  const booking = (await one(db, 'SELECT * FROM bookings WHERE id = ?', bookingId))!;
  const whole = { bookingId, amount: Number(payment.amount), paymentId: String(payment.id) };
  // The charge, then its fee: money that moved, whatever becomes of the booking (request 35).
  await moved(db, { bookingId, type: 'charge', amount: whole.amount, reference: bookingId, at: now });
  await moved(db, { bookingId, type: 'fee', amount: -Number(payment.fee), reference: bookingId, at: now });
  await issueReceipt(db, { kind: 'payment', bookingId, amount: whole.amount, source: whole.paymentId, at: now });
  if (booking.payment_id || booking.declared) {
    await addRefund(db, { ...whole, kind: 'excess' });
    return;
  }
  if (!booking.payment_id)
    await run(
      db,
      'UPDATE bookings SET payment_id = ?, paid_amount = ?, fee = ?, paid_at = ? WHERE id = ?',
      String(payment.id),
      Number(payment.amount),
      Number(payment.fee),
      now,
      bookingId,
    );
  if (booking.status === 'lapsed') await addRefund(db, { ...whole, kind: 'lapse' });
  if (booking.status === 'cancelled') await refundCancellation(db, bookingId);
}

/**
 * A refund's word (requests 31 and 29): `refunded` when the provider says it succeeded, and that is
 * final; a failure of the attempt under way makes it owed again, and it is asked again.
 */
async function refundEvent(db: Database, event: ProviderEvent) {
  const data = event.data;
  const providerId = String(data.id);
  let attempt = await one(db, 'SELECT refund_id FROM refund_attempts WHERE provider_id = ?', providerId);
  if (!attempt) {
    // One OpenStay asked for, whose answer it did not keep yet: its booking, by the reference, and its amount.
    const refund = await one(
      db,
      `SELECT id FROM refunds WHERE booking_id = ? AND amount = ? AND status IN ('owed', 'pending') AND provider_id IS NULL
       ORDER BY created_at LIMIT 1`,
      String(data.reference),
      Number(data.amount),
    );
    if (!refund) return;
    await run(db, 'INSERT INTO refund_attempts (provider_id, refund_id) VALUES (?, ?)', providerId, String(refund.id));
    await run(db, `UPDATE refunds SET status = 'pending', provider_id = ? WHERE id = ?`, providerId, String(refund.id));
    attempt = { refund_id: refund.id };
  }
  const refund = (await one(db, 'SELECT * FROM refunds WHERE id = ?', String(attempt.refund_id)))!;
  if (refund.status === 'refunded') return;
  if (event.type === 'refund.succeeded') {
    const now = Date.now();
    await run(
      db,
      `UPDATE refunds SET status = 'refunded', refunded_at = ?, provider_id = ? WHERE id = ?`,
      now,
      providerId,
      String(refund.id),
    );
    await run(
      db,
      'UPDATE bookings SET refunded = refunded + ? WHERE id = ?',
      Number(refund.amount),
      String(refund.booking_id),
    );
    await moved(db, {
      bookingId: String(refund.booking_id),
      type: 'refund',
      amount: -Number(refund.amount),
      reference: String(data.reference ?? refund.booking_id),
      at: now,
    });
    await issueReceipt(db, {
      kind: 'refund',
      bookingId: String(refund.booking_id),
      amount: Number(refund.amount),
      source: String(refund.id),
      at: now,
    });
  }
  if (event.type === 'refund.failed' && refund.status === 'pending' && refund.provider_id === providerId)
    await run(
      db,
      `UPDATE refunds SET status = 'owed', attempt = attempt + 1, provider_id = NULL WHERE id = ?`,
      String(refund.id),
    );
}

/**
 * A dispute's word (request 39): opened, then closed won or lost, whatever order the words came in. A
 * lost one took the disputed amount back: a movement on the host's statement.
 */
async function disputeEvent(db: Database, event: ProviderEvent) {
  const data = event.data;
  const payment = await one(db, 'SELECT booking_id FROM payments WHERE id = ?', String(data.payment));
  if (!payment) return;
  const [id, bookingId, amount, now] = [String(data.id), String(payment.booking_id), Number(data.amount), Date.now()];
  if (event.type === 'dispute.created')
    await run(
      db,
      `INSERT INTO disputes (id, booking_id, amount, status, created_at) VALUES (?, ?, ?, 'open', ?) ON CONFLICT DO NOTHING`,
      id,
      bookingId,
      amount,
      now,
    );
  const outcome = String(data.outcome);
  if (event.type !== 'dispute.closed' || (outcome !== 'won' && outcome !== 'lost')) return;
  const existing = await one(db, 'SELECT status FROM disputes WHERE id = ?', id);
  if (existing && existing.status !== 'open') return;
  if (existing) await run(db, 'UPDATE disputes SET status = ?, closed_at = ? WHERE id = ?', outcome, now, id);
  else
    await run(
      db,
      'INSERT INTO disputes (id, booking_id, amount, status, created_at, closed_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      bookingId,
      amount,
      outcome,
      now,
      now,
    );
  if (outcome === 'lost')
    await moved(db, { bookingId, type: 'dispute', amount: -amount, reference: bookingId, at: now });
}

/** Payout accounts (request 26), paying a booking (request 27) and the provider's webhooks. */
export function paymentRoutes(app: FastifyInstance, db: Database, settings: PaymentSettings) {
  const { provider } = settings;

  app.post('/hosts/me/payout-account', async request => {
    const caller = await host(db, request);
    const account = await transaction(db, async () => {
      const existing = await one(db, 'SELECT * FROM payout_accounts WHERE host_id = ?', caller.id);
      if (existing) return existing;
      const id = randomUUID();
      await run(
        db,
        'INSERT INTO payout_accounts (host_id, id, created_at) VALUES (?, ?, ?)',
        caller.id,
        id,
        Date.now(),
      );
      return { id, provider_id: null } as Row;
    });
    if (!account.provider_id) {
      // The same key for the same account: asking again, or after a crash, opens no second one.
      const answer = await provider.post('/accounts', { reference: caller.id }, `account-${String(account.id)}`);
      if (answer.status !== 201 && answer.status !== 200) throw unavailable(provider);
      await run(
        db,
        'UPDATE payout_accounts SET provider_id = ?, onboarding_url = ? WHERE host_id = ? AND provider_id IS NULL',
        String(answer.body.id),
        String(answer.body.onboardingUrl),
        caller.id,
      );
    }
    return presentAccount((await one(db, 'SELECT * FROM payout_accounts WHERE host_id = ?', caller.id))!);
  });

  /**
   * The traveller pays: OpenStay asks the provider for a payment of the total, or gives the one under
   * way. The key names the booking and how many payments of it came before: two asks at once, or one
   * again after a crash, get one payment; a payment that failed leaves room for a new one.
   */
  app.post('/bookings/:id/pay', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    const { traveller } = await visibleBooking(db, id, caller);
    if (!traveller) throw forbidden('not-the-traveller');
    await transaction(db, () => lapseIfOverdue(db, id));
    const { row: booking } = await visibleBooking(db, id, caller);
    if (statusOf(booking) !== 'confirmed') throw notAllowed('not-confirmed');
    if (booking.declared) throw notAllowed('declared-paid');
    if (booking.due_by === null || booking.due_by === undefined) throw notAllowed('nothing-due');
    if (booking.payment_id) throw notAllowed('already-paid');
    let open = await openPayment(db, id);
    if (!open) {
      const before = await all(db, 'SELECT id FROM payments WHERE booking_id = ?', id);
      const answer = await provider.post(
        '/payments',
        { amount: Number(booking.total), reference: id },
        `payment-${id}-${before.length}`,
      );
      if (answer.status !== 201 && answer.status !== 200) throw unavailable(provider);
      await run(
        db,
        `INSERT INTO payments (id, booking_id, amount, status, pay_url, created_at) VALUES (?, ?, ?, 'requires_payment', ?, ?)
         ON CONFLICT (id) DO UPDATE SET pay_url = excluded.pay_url`,
        String(answer.body.id),
        id,
        Number(answer.body.amount),
        String(answer.body.payUrl),
        Date.now(),
      );
      open = (await one(db, 'SELECT * FROM payments WHERE id = ?', String(answer.body.id)))!;
    }
    return {
      paymentId: open.id,
      payUrl: open.pay_url,
      ...(open.status === 'requires_action' && { actionUrl: open.action_url }),
    };
  });

  /**
   * The host (or a manager) gives money back of their own accord (request 32): at least a cent, with a
   * reason, never past what was paid with every other refund of the booking, whatever its status.
   */
  app.post('/bookings/:id/refunds', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    const body = bodyOf(request);
    const amount = integer(body, 'amount');
    const reason = string(body, 'reason');
    const refundId = await transaction(db, async () => {
      const { row: booking, access } = await visibleBooking(db, id, caller);
      if (access !== 'manage') throw forbidden('not-the-host');
      if (amount < 1) throw notAllowed('invalid-amount');
      const length = [...reason].length;
      if (length < 1 || length > 200 || reason.trim() === '') throw notAllowed('invalid-reason');
      if (!booking.payment_id) throw notAllowed('not-paid');
      if ((await refundsTotal(db, id)) + amount > Number(booking.paid_amount)) throw notAllowed('more-than-paid');
      return addRefund(db, { bookingId: id, kind: 'host', amount, reason, by: caller.id });
    });
    settings.wake();
    return reply.code(201).send({ id: refundId });
  });

  /**
   * The host (or a manager) declares a payment due as paid directly (request 36): it reads `declared`,
   * never verified, no longer lapses, is not paid through the provider and gives no payout.
   */
  app.post('/bookings/:id/declare-paid', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await transaction(db, async () => {
      await lapseIfOverdue(db, id);
      const { row: booking, access } = await visibleBooking(db, id, caller);
      if (access !== 'manage') throw forbidden('not-the-host');
      if (statusOf(booking) !== 'confirmed') throw notAllowed('not-confirmed');
      if ((await paymentOf(db, booking))?.status !== 'due') throw notAllowed('payment-not-due');
      await run(db, 'UPDATE bookings SET declared = 1 WHERE id = ?', id);
    });
    return reply.code(204).send();
  });

  app.get('/bookings/:id/refunds', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await visibleBooking(db, id, caller);
    return (await all(db, 'SELECT * FROM refunds WHERE booking_id = ? ORDER BY created_at, seq', id)).map(row => ({
      id: row.id,
      amount: row.amount,
      reason: row.reason ?? null,
      by: row.by_account ?? null,
      status: row.status,
      at: iso(Number(row.created_at)),
    }));
  });

  app.get('/hosts/me/payout-account', async request => {
    const caller = await host(db, request);
    const account = await one(
      db,
      'SELECT * FROM payout_accounts WHERE host_id = ? AND provider_id IS NOT NULL',
      caller.id,
    );
    if (!account) throw notFound();
    return presentAccount(account);
  });

  // The webhook's signature is over the body as sent: it is read as text, and parsed once believed.
  void app.register(async scoped => {
    scoped.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => done(null, body));
    scoped.post('/payments/webhook', async (request, reply) => {
      const raw = typeof request.body === 'string' ? request.body : '';
      if (!signedBy(settings.webhookSecret, request.headers['provider-signature'], raw))
        return reply.code(400).send({ error: 'invalid-signature' });
      let event: ProviderEvent;
      try {
        event = JSON.parse(raw) as ProviderEvent;
      } catch {
        return reply.code(400).send({ error: 'invalid-body' });
      }
      if (typeof event?.id !== 'string' || typeof event.type !== 'string' || typeof event.data !== 'object')
        return reply.code(400).send({ error: 'invalid-event' });
      await transaction(db, async () => {
        const seen = await all(db, 'SELECT id FROM webhook_events WHERE id = ?', event.id);
        if (seen.length > 0) return;
        await run(
          db,
          'INSERT INTO webhook_events (id, type, received_at) VALUES (?, ?, ?)',
          event.id,
          event.type,
          Date.now(),
        );
        await handle(db, { ...event, created: Number(event.created) || 0, data: event.data ?? {} });
      });
      settings.wake();
      return reply.code(200).send({ received: true });
    });
  });
}
