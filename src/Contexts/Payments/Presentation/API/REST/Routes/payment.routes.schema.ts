/** The payment a traveller goes to: the provider's id for it, and the url where it is paid. */
export const PayBookingResSchema = {
  type: 'object',
  required: ['paymentId', 'payUrl'],
  properties: {
    paymentId: { type: 'string' },
    payUrl: { type: 'string' },
  },
};
