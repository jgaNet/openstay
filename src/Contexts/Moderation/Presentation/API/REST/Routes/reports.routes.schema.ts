/** The report's id, in the path. */
export const ReportParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** A report as the queue lists it: its subject, who reported it and why, and when. `details` is a listing's or an experience's, else `null`. */
const QueueItemProperties = {
  id: { type: 'string' },
  kind: { type: 'string', enum: ['message', 'review', 'listing', 'passport-photo', 'experience'] },
  subjectId: { type: 'string' },
  reporterId: { type: 'string' },
  reason: { type: 'string' },
  details: { type: ['string', 'null'] },
  createdAt: { type: 'string' },
} as const;

/** What an approval of a decision on the report binds (ADR 117). */
const DigestProperty = {
  type: 'string',
  description: 'What an approval of a decision on the report binds (ADR 117)',
} as const;

/** The open reports, the oldest first. */
export const ListOpenReportsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'kind', 'subjectId', 'reporterId', 'reason', 'details', 'createdAt', 'digest'],
      properties: { ...QueueItemProperties, digest: DigestProperty },
    },
  },
} as const;

/** Any report, open or closed: how it was closed, its note, who closed it and when, are `null` while it is open. */
export const GetReportResSchema = {
  200: {
    type: 'object',
    required: [
      'id',
      'kind',
      'subjectId',
      'reporterId',
      'reason',
      'details',
      'createdAt',
      'status',
      'note',
      'closedBy',
      'closedAt',
      'appeal',
      'digest',
    ],
    properties: {
      ...QueueItemProperties,
      status: { type: 'string', enum: ['open', 'dismissed', 'upheld'] },
      note: { type: ['string', 'null'] },
      closedBy: { type: ['string', 'null'] },
      closedAt: { type: ['string', 'null'] },
      appeal: {
        type: ['object', 'null'],
        description: 'The appeal made on this report by the person the decision concerns (ADR 154), or null',
        required: ['status', 'reason', 'madeAt', 'note', 'answeredBy', 'answeredAt'],
        properties: {
          status: { type: 'string', enum: ['open', 'confirmed', 'reversed'] },
          reason: { type: 'string' },
          madeAt: { type: 'string' },
          note: { type: ['string', 'null'] },
          answeredBy: { type: ['string', 'null'] },
          answeredAt: { type: ['string', 'null'] },
        },
      },
      digest: DigestProperty,
    },
  },
} as const;

/** The shape only: a note is text. Its length, 1 to 500 characters, is the report's to refuse (API-BODY-SHAPE). */
export const CloseReportBodySchema = {
  type: 'object',
  required: ['note'],
  properties: {
    note: { type: 'string' },
    approvalId: {
      type: 'string',
      description: 'The administrator’s approval of this decision (ADR 117), from a channel that requires one',
    },
  },
} as const;

/** The report's id and how it is closed now, once the operation has run; a refusal is named by the rule that refused it. */
export const CloseReportResSchema = {
  200: {
    type: 'object',
    required: ['id', 'status'],
    properties: { id: { type: 'string' }, status: { type: 'string', enum: ['dismissed', 'upheld'] } },
  },
  401: { type: 'object', properties: { message: { type: 'string' } } },
  403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  422: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
} as const;

/** The shape only: a reason is one of the list and the details at most 1,000 characters, which the report refuses (API-BODY-SHAPE). */
export const ReportListingBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' }, details: { type: 'string' } },
} as const;

/** The report's id, once the operation has run; a refusal is named by the rule that refused it. */
export const ReportListingResSchema = {
  201: {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'string' } },
  },
  401: { type: 'object', properties: { message: { type: 'string' } } },
  404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  422: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
} as const;

/** The shape only, as a listing report's: the reason and the details are the report's to refuse (API-BODY-SHAPE). */
export const ReportExperienceBodySchema = ReportListingBodySchema;

/** The report's id, once the operation has run; a refusal is named by the rule that refused it. */
export const ReportExperienceResSchema = ReportListingResSchema;
/** The appeals waiting for an answer, the oldest first (ADR 154): the report, its subject and owner, the reason and the decision contested. */
export const ListOpenAppealsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: [
        'reportId',
        'kind',
        'subjectId',
        'ownerId',
        'reason',
        'madeAt',
        'decisionNote',
        'decidedBy',
        'decidedAt',
        'digest',
      ],
      properties: {
        reportId: { type: 'string' },
        kind: { type: 'string', enum: ['message', 'review', 'listing', 'passport-photo', 'experience'] },
        subjectId: { type: 'string' },
        ownerId: { type: 'string' },
        reason: { type: 'string' },
        madeAt: { type: 'string' },
        decisionNote: { type: 'string' },
        decidedBy: { type: 'string' },
        decidedAt: { type: 'string' },
        digest: { type: 'string', description: 'What an approval of an answer to the appeal binds (ADR 117)' },
      },
    },
  },
} as const;

/** The shape only: a reason is text. Its length, 1 to 2,000 characters, is the case's to refuse (API-BODY-SHAPE). */
export const AppealReportBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' } },
} as const;

/** The report's id and that its appeal is open, once the operation has run; a refusal is named by the rule that refused it. */
export const AppealReportResSchema = {
  200: {
    type: 'object',
    required: ['id', 'appeal'],
    properties: { id: { type: 'string' }, appeal: { type: 'string', enum: ['open'] } },
  },
  401: { type: 'object', properties: { message: { type: 'string' } } },
  403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  422: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
} as const;

/** The report's id and how its appeal was answered, once the operation has run; a refusal is named by the rule that refused it. */
export const AnswerAppealResSchema = {
  200: {
    type: 'object',
    required: ['id', 'appeal'],
    properties: { id: { type: 'string' }, appeal: { type: 'string', enum: ['confirmed', 'reversed'] } },
  },
  401: { type: 'object', properties: { message: { type: 'string' } } },
  403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  422: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
} as const;
