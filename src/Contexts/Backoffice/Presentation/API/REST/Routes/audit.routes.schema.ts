/** The subject whose entries are read, in the query string: a request without it is refused with 400. */
export const AuditQuerySchema = {
  type: 'object',
  required: ['subjectId'],
  properties: { subjectId: { type: 'string' } },
} as const;

/** The entries about the subject, the oldest first. `note` is `null` for a decision that takes none. */
export const ListAuditEntriesResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'at', 'adminId', 'action', 'subjectId', 'note'],
      properties: {
        id: { type: 'string' },
        at: { type: 'string' },
        adminId: { type: 'string' },
        action: { type: 'string' },
        subjectId: { type: 'string' },
        note: { type: ['string', 'null'] },
      },
    },
  },
} as const;
