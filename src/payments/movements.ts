/** A movement of money: a payment (`charge`), the provider's fee for it (`fee`), a refund, a payout, or a lost dispute (`dispute`). */
export type MovementType = 'charge' | 'fee' | 'refund' | 'payout' | 'dispute';

/**
 * Every movement of money OpenStay has seen, as a union with the columns `host_id` (the host of the booking it is for), `at`
 * (when the provider said it happened), `ord` (the order of kinds at one time: a charge before its fee), `id`, `type`,
 * `booking_id` (the booking it is for), `reference` (what the provider was given for it: the booking's id, except for a payout
 * of several bookings, which is referenced by its own id), `currency` (the currency of its amount, as the payment, refund, payout
 * or dispute it is of) and `amount` (in the currency's minor unit, money coming to the host positive, money leaving it negative). A payment is listed once it succeeded, its fee only when the provider took one; a refund once it
 * succeeded; a payout once it was paid, one line for each booking it pays, each for that booking's share, so the lines of a payout
 * add up to what the provider moved for its reference; a dispute once it closed lost, for the disputed amount, taken back. Each is
 * dated by the provider's webhook (`settled_at`), or by its creation for a row settled before that was kept.
 */
export const MOVEMENTS = `
  SELECT b.host_id AS host_id, COALESCE(p.settled_at, p.created_at) AS at, 0 AS ord, p.id AS id, 'charge' AS type,
         p.booking_id AS booking_id, p.booking_id AS reference, p.currency AS currency, p.amount AS amount
    FROM payments p JOIN bookings b ON b.id = p.booking_id
   WHERE p.status = 'succeeded'
  UNION ALL
  SELECT b.host_id, COALESCE(p.settled_at, p.created_at), 1, p.id, 'fee', p.booking_id, p.booking_id, p.currency, -p.fee
    FROM payments p JOIN bookings b ON b.id = p.booking_id
   WHERE p.status = 'succeeded' AND p.fee > 0
  UNION ALL
  SELECT b.host_id, COALESCE(r.settled_at, r.created_at), 2, r.id, 'refund', r.booking_id, r.booking_id, r.currency, -r.amount
    FROM refunds r JOIN bookings b ON b.id = r.booking_id
   WHERE r.status = 'succeeded'
  UNION ALL
  SELECT o.host_id, COALESCE(o.settled_at, o.created_at), 3, o.id || ':' || pb.booking_id, 'payout', pb.booking_id,
         o.reference, o.currency, -pb.amount
    FROM payouts o JOIN payout_bookings pb ON pb.payout_id = o.id
   WHERE o.status = 'paid'
  UNION ALL
  SELECT b.host_id, COALESCE(d.settled_at, d.created_at), 4, d.id, 'dispute', d.booking_id, d.booking_id, d.currency, -d.amount
    FROM disputes d JOIN bookings b ON b.id = d.booking_id
   WHERE d.status = 'lost'
`;
