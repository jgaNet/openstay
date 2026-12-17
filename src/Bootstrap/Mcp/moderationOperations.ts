import { IResult, Result } from '@Architecture/Domain';
import { awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { RefuseListingVerificationCommandEvent } from '@Contexts/Listings/Application/Commands/RefuseListingVerification/RefuseListingVerificationCommandEvent';
import { ReinstateListingCommandEvent } from '@Contexts/Listings/Application/Commands/ReinstateListing/ReinstateListingCommandEvent';
import { VerifyListingCommandEvent } from '@Contexts/Listings/Application/Commands/VerifyListing/VerifyListingCommandEvent';
import { GetListingToModerateQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingToModerate/GetListingToModerateQueryHandler';
import { AcceptSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/AcceptSettingProposal/AcceptSettingProposalCommandEvent';
import { MergeSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/MergeSettingProposal/MergeSettingProposalCommandEvent';
import { RefuseSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/RefuseSettingProposal/RefuseSettingProposalCommandEvent';
import { ListSettingProposalsQueryHandler } from '@Contexts/Listings/Application/Queries/ListSettingProposals/ListSettingProposalsQueryHandler';
import { ListVerificationRequestsQueryHandler } from '@Contexts/Listings/Application/Queries/ListVerificationRequests/ListVerificationRequestsQueryHandler';
import {
  AcceptSettingProposalBodySchema,
  DecideSettingProposalResSchema,
  ListSettingProposalsResSchema,
  MergeSettingProposalBodySchema,
  RefuseSettingProposalBodySchema,
  GetListingToModerateResSchema,
  ListVerificationRequestsResSchema,
  RefuseListingVerificationBodySchema,
  RefuseListingVerificationResSchema,
  ReinstateListingBodySchema,
  ReinstateListingResSchema,
  VerifyListingBodySchema,
  VerifyListingResSchema,
} from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';
import { DismissReportCommandEvent } from '@Contexts/Moderation/Application/Commands/DismissReport/DismissReportCommandEvent';
import { UpholdReportCommandEvent } from '@Contexts/Moderation/Application/Commands/UpholdReport/UpholdReportCommandEvent';
import { GetOpenReportsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetOpenReports/GetOpenReportsQueryHandler';
import { GetOpenAppealsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetOpenAppeals/GetOpenAppealsQueryHandler';
import { AppealReportCommandEvent } from '@Contexts/Moderation/Application/Commands/AppealReport/AppealReportCommandEvent';
import { ConfirmAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ConfirmAppeal/ConfirmAppealCommandEvent';
import { ReverseAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ReverseAppeal/ReverseAppealCommandEvent';
import { GetReportQueryHandler } from '@Contexts/Moderation/Application/Queries/GetReport/GetReportQueryHandler';
import {
  AnswerAppealResSchema,
  AppealReportBodySchema,
  AppealReportResSchema,
  ListOpenAppealsResSchema,
  CloseReportBodySchema,
  CloseReportResSchema,
  GetReportResSchema,
  ListOpenReportsResSchema,
} from '@Contexts/Moderation/Presentation/API/REST/Routes/reports.routes.schema';

import { answer, Operation, PendingOperation, str, withId, type Answers, type JsonSchema } from './table';

type Input = Record<string, unknown>;

/** Publishes the command and waits for it, as the route's `awaitCommand` does: its result, or its refusal by name. */
async function decided(
  command: Operation['command'],
  input: Input,
  context: ExecutionContext,
): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(command!(input), context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS || !operation.result?.isSuccess())
    return Result.fail(new PendingOperation(operation.id));
  return Result.ok(operation.result.data);
}

const body = (schemas: unknown): JsonSchema => schemas as JsonSchema;

/**
 * The administrators' decisions over MCP (ADR 117): the queues of verification requests and of reports, a listing and a report as an
 * administrator decides on them, and each decision — a verification, its refusal, a reinstatement, a report dismissed or upheld — on
 * the administrator's approval, bound to the digest the read answers. The appeal of an upheld decision by the person it concerns, the
 * appeals waiting for an answer, and the answer to one — confirmed or reversed by another administrator, on approval (ADR 154). The handlers decide who is an administrator; the documents of a
 * verification request are never read here: the reads name them and answer the page where the administrator reads them.
 */
export const moderationOperations: Operation[] = [
  {
    name: 'ListVerificationRequests',
    kind: 'query',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListVerificationRequestsResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application
        .getModule('Listings')
        .getQuery(ListVerificationRequestsQueryHandler)
        .handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetListingToModerate',
    kind: 'query',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string' } } },
    output: answer(GetListingToModerateResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Listings')
        .getQuery(GetListingToModerateQueryHandler)
        .handle({ listingId: String(input.listingId) }, context);
    },
  },
  {
    name: 'VerifyListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('listingId', body(VerifyListingBodySchema)),
    output: answer(VerifyListingResSchema as unknown as Answers),
    command: input =>
      VerifyListingCommandEvent.set({
        listingId: String(input.listingId),
        note: String(input.note),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'RefuseListingVerification',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('listingId', body(RefuseListingVerificationBodySchema)),
    output: answer(RefuseListingVerificationResSchema as unknown as Answers),
    command: input =>
      RefuseListingVerificationCommandEvent.set({
        listingId: String(input.listingId),
        reason: String(input.reason),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'ReinstateListing',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('listingId', body(ReinstateListingBodySchema)),
    output: answer(ReinstateListingResSchema as unknown as Answers),
    command: input =>
      ReinstateListingCommandEvent.set({
        listingId: String(input.listingId),
        note: String(input.note),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'ListSettingProposals',
    kind: 'query',
    context: 'Listings',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListSettingProposalsResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application
        .getModule('Listings')
        .getQuery(ListSettingProposalsQueryHandler)
        .handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'AcceptSettingProposal',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('proposalId', body(AcceptSettingProposalBodySchema)),
    output: answer(DecideSettingProposalResSchema as unknown as Answers),
    command: input =>
      AcceptSettingProposalCommandEvent.set({
        proposalId: String(input.proposalId),
        name: String(input.name),
        family: String(input.family),
        labels: input.labels as { fr: string; en: string },
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'MergeSettingProposal',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('proposalId', body(MergeSettingProposalBodySchema)),
    output: answer(DecideSettingProposalResSchema as unknown as Answers),
    command: input =>
      MergeSettingProposalCommandEvent.set({
        proposalId: String(input.proposalId),
        into: String(input.into),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'RefuseSettingProposal',
    kind: 'command',
    context: 'Listings',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('proposalId', body(RefuseSettingProposalBodySchema)),
    output: answer(DecideSettingProposalResSchema as unknown as Answers),
    command: input =>
      RefuseSettingProposalCommandEvent.set({
        proposalId: String(input.proposalId),
        reason: String(input.reason),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'GetOpenReports',
    kind: 'query',
    context: 'Moderation',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListOpenReportsResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application.getModule('Moderation').getQuery(GetOpenReportsQueryHandler).handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'GetReport',
    kind: 'query',
    context: 'Moderation',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['reportId'], properties: { reportId: { type: 'string' } } },
    output: answer(GetReportResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Moderation')
        .getQuery(GetReportQueryHandler)
        .handle({ id: String(input.reportId) }, context);
    },
  },
  {
    name: 'DismissReport',
    kind: 'command',
    context: 'Moderation',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('reportId', body(CloseReportBodySchema)),
    output: answer(CloseReportResSchema as unknown as Answers),
    command: input =>
      DismissReportCommandEvent.set({
        reportId: String(input.reportId),
        note: String(input.note),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'UpholdReport',
    kind: 'command',
    context: 'Moderation',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('reportId', body(CloseReportBodySchema)),
    output: answer(CloseReportResSchema as unknown as Answers),
    command: input =>
      UpholdReportCommandEvent.set({
        reportId: String(input.reportId),
        note: String(input.note),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'AppealReport',
    kind: 'command',
    context: 'Moderation',
    anonymous: false,
    idempotent: false,
    input: withId('reportId', body(AppealReportBodySchema)),
    output: answer(AppealReportResSchema as unknown as Answers),
    command: input => AppealReportCommandEvent.set({ reportId: String(input.reportId), reason: String(input.reason) }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'GetOpenAppeals',
    kind: 'query',
    context: 'Moderation',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListOpenAppealsResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application.getModule('Moderation').getQuery(GetOpenAppealsQueryHandler).handle({}, context);
      return result.isFailure() ? result : Result.ok({ items: result.data });
    },
  },
  {
    name: 'ConfirmAppeal',
    kind: 'command',
    context: 'Moderation',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('reportId', body(CloseReportBodySchema)),
    output: answer(AnswerAppealResSchema as unknown as Answers),
    command: input =>
      ConfirmAppealCommandEvent.set({
        reportId: String(input.reportId),
        note: String(input.note),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
  {
    name: 'ReverseAppeal',
    kind: 'command',
    context: 'Moderation',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: withId('reportId', body(CloseReportBodySchema)),
    output: answer(AnswerAppealResSchema as unknown as Answers),
    command: input =>
      ReverseAppealCommandEvent.set({
        reportId: String(input.reportId),
        note: String(input.note),
        approvalId: str(input.approvalId),
      }),
    async run(input, context) {
      return decided(this.command, input, context);
    },
    async answer(_input, result) {
      return Result.ok(result);
    },
  },
];
