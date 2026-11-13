const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** The conflicts as they are now, in the order of the booking's check-in, then UID (feature 97). */
export const GetCalendarConflictsResSchema = {
  200: {
    type: 'array',
    description: 'The imported events that share nights with a confirmed booking of the listing, as they are now',
    items: {
      type: 'object',
      required: ['bookingId', 'url', 'uid', 'from', 'to'],
      properties: {
        bookingId: { type: 'string' },
        url: { type: 'string' },
        uid: { type: 'string' },
        from: { type: 'string', description: 'YYYY-MM-DD: the first night of the event' },
        to: { type: 'string', description: 'YYYY-MM-DD: the day after its last night' },
      },
    },
  },
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing the caller can read has that id' },
} as const;
