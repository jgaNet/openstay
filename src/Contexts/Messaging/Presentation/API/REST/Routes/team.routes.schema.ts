/**
 * The conversations with the Port Ouvert team (ADR 133). The bodies are checked for their shape only: a field missing or of the wrong type
 * is a 400. Which audiences and texts are allowed (a kind of the list, 1 to 500 accounts, 1 to 2,000 characters) is the domain's to
 * refuse, as the operation's error.
 */
export const MessageAccountsBodySchema = {
  type: 'object',
  required: ['audience', 'text'],
  properties: {
    audience: {
      type: 'object',
      required: ['kind'],
      properties: {
        kind: { type: 'string', description: 'accounts, hosts, travellers or everyone' },
        accountIds: { type: 'array', items: { type: 'string' }, description: 'The chosen accounts, for kind accounts' },
      },
    },
    text: { type: 'string' },
    approvalId: { type: 'string', description: 'The administrator’s approval, when an assistant asks (ADR 100)' },
  },
} as const;

export const WriteToTeamBodySchema = {
  type: 'object',
  required: ['text'],
  properties: { text: { type: 'string' } },
} as const;

/** The audience, as a query: `accountIds` is a list of ids separated by commas. */
export const CountAudienceQuerySchema = {
  type: 'object',
  required: ['kind'],
  properties: {
    kind: { type: 'string' },
    accountIds: { type: 'string' },
    text: { type: 'string', description: 'The message, for the digest an approval binds' },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' }, error: { type: 'string' } },
} as const;

const AcceptedSchema = {
  type: 'object',
  required: ['operationId'],
  properties: { operationId: { type: 'string' } },
} as const;

export const TeamActionResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}' },
  401: RefusedSchema,
} as const;

const TeamMessageSchema = {
  type: 'object',
  required: ['id', 'fromTeam', 'text', 'sentAt'],
  properties: {
    id: { type: 'string' },
    fromTeam: { type: 'boolean', description: 'True when the Port Ouvert team wrote it, false when the account did' },
    text: { type: 'string' },
    sentAt: { type: 'string' },
  },
} as const;

export const GetMyTeamConversationResSchema = {
  200: {
    type: 'object',
    required: ['id', 'messages', 'unread'],
    properties: {
      id: { type: ['string', 'null'], description: 'Null until the account or the team writes' },
      messages: { type: 'array', description: 'In the order sent', items: TeamMessageSchema },
      unread: { type: 'integer', description: 'The team’s messages the account has not read' },
    },
  },
  401: RefusedSchema,
} as const;

export const GetTeamConversationResSchema = {
  200: {
    type: 'object',
    required: ['id', 'accountId', 'email', 'messages', 'unread'],
    properties: {
      id: { type: 'string' },
      accountId: { type: 'string' },
      email: { type: ['string', 'null'], description: 'Null once the account is closed' },
      messages: {
        type: 'array',
        description: 'In the order sent',
        items: {
          ...TeamMessageSchema,
          required: [...TeamMessageSchema.required, 'senderId'],
          properties: {
            ...TeamMessageSchema.properties,
            senderId: { type: 'string', description: 'The account, or the administrator who wrote as the team' },
          },
        },
      },
      unread: { type: 'integer', description: 'The account’s messages no administrator has read' },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

export const GetTeamConversationsResSchema = {
  200: {
    type: 'array',
    description: 'The latest message first',
    items: {
      type: 'object',
      required: ['id', 'accountId', 'email', 'lastMessage', 'unread'],
      properties: {
        id: { type: 'string' },
        accountId: { type: 'string' },
        email: { type: ['string', 'null'] },
        lastMessage: {
          type: 'object',
          required: ['text', 'fromTeam', 'sentAt'],
          properties: { text: { type: 'string' }, fromTeam: { type: 'boolean' }, sentAt: { type: 'string' } },
        },
        unread: { type: 'integer', description: 'The account’s messages no administrator has read' },
      },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
} as const;

export const CountAudienceResSchema = {
  200: {
    type: 'object',
    required: ['recipients', 'unknown', 'digest'],
    properties: {
      recipients: { type: 'integer', description: 'The accounts the message would reach if it were sent now' },
      unknown: {
        type: 'array',
        items: { type: 'string' },
        description: 'The chosen accounts that are not open accounts: the message would be refused',
      },
      digest: { type: 'string', description: 'What an approval of this message to this audience binds (ADR 100)' },
    },
  },
  400: RefusedSchema,
  401: RefusedSchema,
  403: RefusedSchema,
} as const;
