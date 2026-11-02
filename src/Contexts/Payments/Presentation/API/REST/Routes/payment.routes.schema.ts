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
