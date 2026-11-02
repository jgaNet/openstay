/**
 * The payment a traveller goes to: the provider's id for it, the url where it is paid, and the url where the traveller acts
 * while the provider waits for that action (null otherwise; docs/adr/0030-strong-authentication.md).
 */
export const PayBookingResSchema = {
  type: 'object',
  required: ['paymentId', 'payUrl', 'actionUrl'],
  properties: {
    paymentId: { type: 'string' },
    payUrl: { type: 'string' },
    actionUrl: { type: ['string', 'null'] },
  },
};

/** The refund a host asks for: an amount in cents and a reason. Whether the amount and the reason are allowed is the domain's to say. */
export const RefundBookingBodySchema = {
  type: 'object',
  required: ['amount', 'reason'],
  properties: {
    amount: { type: 'integer' },
    reason: { type: 'string' },
  },
};

/** The refund made, by its id. */
export const RefundIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

/** The refunds of a booking, oldest first; `by` is the account that refunded, null for the cancellation's or a lapse's. */
export const BookingRefundsResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['id', 'amount', 'reason', 'by', 'status', 'at'],
    properties: {
      id: { type: 'string' },
      amount: { type: 'integer' },
      reason: { type: 'string' },
      by: { type: ['string', 'null'] },
      status: { type: 'string' },
      at: { type: 'string' },
    },
  },
};
