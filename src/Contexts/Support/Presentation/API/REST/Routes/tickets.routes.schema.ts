/** A ticket's id, in the path. */
export const TicketParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** The body that opens a ticket: its subject and its first message. The domain decides what they may be. */
export const OpenTicketBodySchema = {
  type: 'object',
  required: ['subject', 'text'],
  properties: { subject: { type: 'string' }, text: { type: 'string' } },
} as const;

/** The body of a message: its text. */
export const WriteToTicketBodySchema = {
  type: 'object',
  required: ['text'],
  properties: { text: { type: 'string' } },
} as const;

/** The admin listing's query: a status, or none. The domain decides which statuses exist. */
export const TicketsQuerySchema = {
  type: 'object',
  properties: { status: { type: 'string' } },
} as const;

const TicketSummaryProperties = {
  id: { type: 'string' },
  accountId: { type: 'string' },
  subject: { type: 'string' },
  status: { type: 'string', enum: ['open', 'answered', 'closed'] },
  createdAt: { type: 'string' },
} as const;

const TICKET_SUMMARY_REQUIRED = ['id', 'accountId', 'subject', 'status', 'createdAt'] as const;

/** The tickets of an account, or of a status, as the listings answer them. */
export const ListTicketsResSchema = {
  200: {
    type: 'array',
    items: { type: 'object', required: TICKET_SUMMARY_REQUIRED, properties: TicketSummaryProperties },
  },
} as const;

/** One ticket, with its messages the oldest first. */
export const GetTicketResSchema = {
  200: {
    type: 'object',
    required: [...TICKET_SUMMARY_REQUIRED, 'messages'],
    properties: {
      ...TicketSummaryProperties,
      messages: {
        type: 'array',
        items: {
          type: 'object',
          required: ['authorId', 'text', 'at'],
          properties: { authorId: { type: 'string' }, text: { type: 'string' }, at: { type: 'string' } },
        },
      },
    },
  },
} as const;
