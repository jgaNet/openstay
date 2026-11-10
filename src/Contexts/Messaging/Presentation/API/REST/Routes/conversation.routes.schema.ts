/**
 * The bodies are checked for their shape only: a field missing or of the wrong type is a 400. Which texts are allowed (1 to 2,000
 * characters) and which bookings may be named is the domain's to refuse, as the operation's error.
 */
export const StartConversationBodySchema = {
  type: 'object',
  required: ['listingId', 'text'],
  properties: {
    listingId: { type: 'string' },
    text: { type: 'string' },
    bookingId: { type: ['string', 'null'] },
  },
} as const;

export const SendMessageBodySchema = {
  type: 'object',
  required: ['text'],
  properties: { text: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const AcceptedSchema = {
  type: 'object',
  required: ['operationId'],
  properties: { operationId: { type: 'string' } },
} as const;

export const ActionResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}' },
  401: RefusedSchema,
} as const;

export const GetConversationResSchema = {
  200: {
    type: 'object',
    required: ['id', 'listingId', 'travellerId', 'hostId', 'bookingId', 'messages'],
    properties: {
      id: { type: 'string' },
      listingId: { type: 'string' },
      travellerId: { type: 'string' },
      hostId: { type: 'string', description: "The listing's host" },
      bookingId: { type: ['string', 'null'] },
      messages: {
        type: 'array',
        description: 'In the order sent',
        items: {
          type: 'object',
          required: ['id', 'senderId', 'text', 'sentAt', 'masked'],
          properties: {
            id: { type: 'string' },
            senderId: { type: 'string' },
            text: {
              type: 'string',
              description: 'As the caller may see it: contact details are [hidden] until a stay is paid',
            },
            sentAt: { type: 'string' },
            masked: { type: 'boolean', description: 'True when contact details were held back from the text' },
          },
        },
      },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

export const GetMyConversationsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'listingId', 'travellerId', 'hostId', 'lastMessageAt', 'unread'],
      properties: {
        id: { type: 'string' },
        listingId: { type: 'string' },
        travellerId: { type: 'string' },
        hostId: { type: 'string' },
        lastMessageAt: { type: 'string' },
        unread: { type: 'integer', description: 'The messages of it unread for the caller' },
      },
    },
  },
  401: RefusedSchema,
} as const;

export const UnreadMessagesResSchema = {
  200: {
    type: 'object',
    required: ['total'],
    properties: {
      total: { type: 'integer', description: 'The unread messages in all the conversations the caller reads' },
    },
  },
  401: RefusedSchema,
} as const;
