/**
 * The body of a change: the kinds it names, each with a boolean. Which kinds exist, and which may be off, is the domain's to decide
 * (request 75), so the schema only says the shape: a value that is not a boolean is refused here, at once.
 */
export const SetNoticePreferencesBodySchema = {
  type: 'object',
  additionalProperties: { type: 'boolean' },
} as const;

/** Every kind of notice with its value. */
export const GetNoticePreferencesResSchema = {
  200: {
    type: 'object',
    required: [
      'booking-confirmed',
      'booking-requested',
      'message',
      'booking-withdrawn',
      'booking-cancelled',
      'email-verification',
    ],
    properties: {
      'booking-confirmed': { type: 'boolean' },
      'booking-requested': { type: 'boolean' },
      message: { type: 'boolean' },
      'booking-withdrawn': { type: 'boolean' },
      'booking-cancelled': { type: 'boolean' },
      'email-verification': { type: 'boolean' },
    },
  },
} as const;
