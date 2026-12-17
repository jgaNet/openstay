import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Application, awaitOperation, ExecutionContext, OperationStatus } from '@Architecture/Application';

import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { GetMyOrganisationsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyOrganisations/GetMyOrganisationsQueryHandler';
import { GetOrganisationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetOrganisation/GetOrganisationQueryHandler';
import { GetTraderInformationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTraderInformation/GetTraderInformationQueryHandler';
import { GetMyAccountResSchema } from '@Contexts/Accounts/Presentation/API/REST/Routes/accounts.routes.schema';
import {
  GetMyOrganisationsResSchema,
  GetOrganisationResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/organisations.routes.schema';
import { ClearTraderInformationCommandEvent } from '@Contexts/Accounts/Application/Commands/ClearTraderInformation/ClearTraderInformationCommandEvent';
import { DeclareTraderInformationCommandEvent } from '@Contexts/Accounts/Application/Commands/DeclareTraderInformation/DeclareTraderInformationCommandEvent';
import {
  DeclareTraderBodySchema,
  GetTraderResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/trader.routes.schema';
import { GetNoticePreferencesQueryHandler } from '@Contexts/Notifications/Application/Queries/GetNoticePreferences/GetNoticePreferencesQueryHandler';
import { GetNoticePreferencesResSchema } from '@Contexts/Notifications/Presentation/API/REST/Routes/notice-preferences.routes.schema';
import { ConfirmTransferCommandEvent } from '@Contexts/Payments/Application/Commands/ConfirmTransfer/ConfirmTransferCommandEvent';
import { ContestTransferCommandEvent } from '@Contexts/Payments/Application/Commands/ContestTransfer/ContestTransferCommandEvent';
import { ApplyBankDetailsProposalCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyBankDetailsProposal/ApplyBankDetailsProposalCommandEvent';
import { ProposeBankDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/ProposeBankDetails/ProposeBankDetailsCommandEvent';
import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { DeclareInvoicingDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/DeclareInvoicingDetails/DeclareInvoicingDetailsCommandEvent';
import { CorrectInvoiceCommandEvent } from '@Contexts/Payments/Application/Commands/CorrectInvoice/CorrectInvoiceCommandEvent';
import { RequestInvoiceCommandEvent } from '@Contexts/Payments/Application/Commands/RequestInvoice/RequestInvoiceCommandEvent';
import { GetInvoiceQueryHandler } from '@Contexts/Payments/Application/Queries/GetInvoice/GetInvoiceQueryHandler';
import { GetInvoicingDetailsQueryHandler } from '@Contexts/Payments/Application/Queries/GetInvoicingDetails/GetInvoicingDetailsQueryHandler';
import { GetIssuedInvoicesQueryHandler } from '@Contexts/Payments/Application/Queries/GetIssuedInvoices/GetIssuedInvoicesQueryHandler';
import {
  CorrectInvoiceBodySchema,
  DeclareInvoicingDetailsBodySchema,
  GetInvoiceResSchema,
  GetInvoicingDetailsResSchema,
  GetIssuedInvoicesResSchema,
  RequestInvoiceBodySchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/invoices.routes.schema';
import { VerifyCardCommandEvent } from '@Contexts/Payments/Application/Commands/VerifyCard/VerifyCardCommandEvent';
import { RetryDepositHoldCommandEvent } from '@Contexts/Payments/Application/Commands/RetryDepositHold/RetryDepositHoldCommandEvent';
import { WaiveDepositCommandEvent } from '@Contexts/Payments/Application/Commands/WaiveDeposit/WaiveDepositCommandEvent';
import { GetDepositQueryHandler } from '@Contexts/Payments/Application/Queries/GetDeposit/GetDepositQueryHandler';
import { GetDepositResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/deposits.routes.schema';
import { GetCardCheckQueryHandler } from '@Contexts/Payments/Application/Queries/GetCardCheck/GetCardCheckQueryHandler';
import { GetCardCheckResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/card-check.routes.schema';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { SetPayoutScheduleCommandEvent } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandEvent';
import { GetBankDetailsProposalQueryHandler } from '@Contexts/Payments/Application/Queries/GetBankDetailsProposal/GetBankDetailsProposalQueryHandler';
import { GetBankDetailsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBankDetails/GetBankDetailsQueryHandler';
import { GetBookingPaymentQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingPayment/GetBookingPaymentQueryHandler';
import { GetMyEarningsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyEarnings/GetMyEarningsQueryHandler';
import { GetMyPayoutsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyPayouts/GetMyPayoutsQueryHandler';
import { GetMyStatementQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyStatement/GetMyStatementQueryHandler';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { GetPayoutScheduleQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutSchedule/GetPayoutScheduleQueryHandler';
import { GetTouristTaxCollectedQueryHandler } from '@Contexts/Payments/Application/Queries/GetTouristTaxCollected/GetTouristTaxCollectedQueryHandler';
import {
  GetBankDetailsProposalResSchema,
  GetBankDetailsResSchema,
  ProposeBankDetailsBodySchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/bank-details.routes.schema';
import {
  GetMyEarningsQuerySchema,
  GetMyEarningsResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/earnings.routes.schema';
import {
  ContestTransferBodySchema,
  GetBookingPaymentResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes.schema';
import {
  GetMyPayoutsResSchema,
  GetPayoutAccountResSchema,
  GetPayoutScheduleResSchema,
  SetPayoutScheduleBodySchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payouts.routes.schema';
import {
  GetMyStatementQuerySchema,
  GetMyStatementResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/statement.routes.schema';
import {
  GetTouristTaxQuerySchema,
  GetTouristTaxResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/tourist-tax.routes.schema';
import { ReplyToReviewCommandEvent } from '@Contexts/Reviews/Application/Commands/ReplyToReview/ReplyToReviewCommandEvent';
import { ReportReviewCommandEvent } from '@Contexts/Reviews/Application/Commands/ReportReview/ReportReviewCommandEvent';
import { ReviewGuestCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewGuest/ReviewGuestCommandEvent';
import { GetBookingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetBookingReviews/GetBookingReviewsQueryHandler';
import { GetGuestReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetGuestReviews/GetGuestReviewsQueryHandler';
import {
  GuestReviewBodySchema,
  ReplyBodySchema,
  ReportBodySchema,
} from '@Contexts/Reviews/Presentation/API/REST/Routes/reviews.routes';
import { AnswerClaimCommandEvent } from '@Contexts/Support/Application/Commands/AnswerClaim/AnswerClaimCommandEvent';
import { GetBookingClaimsQueryHandler } from '@Contexts/Support/Application/Queries/GetBookingClaims/GetBookingClaimsQueryHandler';
import { GetClaimQueryHandler } from '@Contexts/Support/Application/Queries/GetClaim/GetClaimQueryHandler';
import {
  AnswerClaimBodySchema,
  GetClaimResSchema,
  ListClaimsResSchema,
} from '@Contexts/Support/Presentation/API/REST/Routes/claims.routes.schema';

import {
  answer,
  APPROVED_ACTION_INPUT,
  Operation,
  PendingOperation,
  str,
  withId,
  type Answers,
  type JsonSchema,
} from './table';

/**
 * The host's journey around their money, their reviews and their account (ADR 99, ADR 101): what Payments pays a host and how, the
 * decisions a host takes on a payment (declaring it paid directly, confirming or contesting a transfer; the two that hold a payment
 * for made without the provider run on the person's approval, bound to the payment's digest), the reviews a host answers and
 * writes, the claims a host answers, and the reads of the account. Setting the bank details runs on the person's approval of a
 * stored intention: a proposal the host's agent makes, which the approval page reads in clear, and which `set_bank_details` applies.
 */
type Input = Record<string, unknown>;
type Build = (input: Input) => CommandEvent<unknown>;
const NOTHING: JsonSchema = { type: 'object', properties: {} };
const ONE = (field: string): JsonSchema => ({
  type: 'object',
  required: [field],
  properties: { [field]: { type: 'string' } },
});

async function publishThen(
  build: Build,
  input: Input,
  context: ExecutionContext,
  after: (result: unknown) => Promise<IResult<unknown>>,
): Promise<IResult<unknown>> {
  const operation = await awaitOperation(context.eventBus.publish(build(input), context));
  if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) return operation.result;
  if (operation.status !== OperationStatus.SUCCESS) return Result.fail(new PendingOperation(operation.id));
  return after(operation.result?.data);
}

const items = <T>(result: IResult<T[]>): IResult<unknown> =>
  result.isFailure() ? result : Result.ok({ items: result.data });
const done = (what: Record<string, unknown>) => async (): Promise<IResult<unknown>> =>
  Result.ok({ done: true, ...what });
const DONE = (field: string): JsonSchema => ({
  type: 'object',
  required: ['done', field],
  properties: { done: { type: 'boolean' }, [field]: { type: 'string' } },
});

const readPayment = (application: Application, context: ExecutionContext, bookingId: string) =>
  application.getModule('Payments').getQuery(GetBookingPaymentQueryHandler).handle({ bookingId }, context);

const readDeposit = (application: Application, context: ExecutionContext, bookingId: string) =>
  application.getModule('Payments').getQuery(GetDepositQueryHandler).handle({ bookingId }, context);

const query = (
  name: string,
  context: string,
  input: JsonSchema,
  output: Answers | undefined,
  run: Operation['run'],
): Operation => ({
  name,
  kind: 'query',
  context,
  anonymous: false,
  idempotent: true,
  input,
  ...(output ? { output: answer(output) } : {}),
  run,
});

export const moneyOperations: Operation[] = [
  // The payment of a booking, and the host's decisions on it.
  query(
    'GetBookingPayment',
    'Payments',
    ONE('bookingId'),
    GetBookingPaymentResSchema as unknown as Answers,
    (input, context, application) => readPayment(application, context, String(input.bookingId)),
  ),
  {
    name: 'DeclarePaidDirectly',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT('bookingId', 'The booking whose payment was made outside Akoste', 'declaration'),
    output: answer(GetBookingPaymentResSchema as unknown as Answers),
    command: input =>
      DeclarePaidDirectlyCommandEvent.set({ bookingId: String(input.bookingId), approvalId: str(input.approvalId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(input, _result, context, application) {
      return readPayment(application, context, String(input.bookingId));
    },
  },
  {
    name: 'ConfirmTransfer',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT('bookingId', 'The booking whose proof of transfer the host confirms', 'confirmation'),
    output: answer(GetBookingPaymentResSchema as unknown as Answers),
    command: input =>
      ConfirmTransferCommandEvent.set({ bookingId: String(input.bookingId), approvalId: str(input.approvalId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(input, _result, context, application) {
      return readPayment(application, context, String(input.bookingId));
    },
  },
  {
    name: 'ContestTransfer',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: withId('bookingId', ContestTransferBodySchema as unknown as JsonSchema),
    output: answer(GetBookingPaymentResSchema as unknown as Answers),
    command: input =>
      ContestTransferCommandEvent.set({ bookingId: String(input.bookingId), reason: String(input.reason) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readPayment(application, context, String(input.bookingId)),
      );
    },
  },
  // A traveller's card, verified at the provider and never charged: a free stay needs one (the free-hosting storm).
  {
    name: 'VerifyCard',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: {
      type: 'object',
      properties: {
        another: {
          type: 'boolean',
          description: "Verify another card, when the provider could not hold a venue's deposit on the one verified",
        },
      },
    },
    output: answer(GetCardCheckResSchema as unknown as Answers),
    command: input => VerifyCardCommandEvent.set({ another: input.another === true }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application.getModule('Payments').getQuery(GetCardCheckQueryHandler).handle(undefined, context),
      );
    },
  },
  query(
    'GetCardCheck',
    'Payments',
    NOTHING,
    GetCardCheckResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetCardCheckQueryHandler).handle(undefined, context),
  ),
  // An event venue's deposit (the event-venues storm): read by both sides, held again by the traveller, waived by the host side.
  query(
    'GetDeposit',
    'Payments',
    ONE('bookingId'),
    GetDepositResSchema as unknown as Answers,
    (input, context, application) => readDeposit(application, context, String(input.bookingId)),
  ),
  {
    name: 'RetryDepositHold',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: ONE('bookingId'),
    output: answer(GetDepositResSchema as unknown as Answers),
    command: input => RetryDepositHoldCommandEvent.set({ bookingId: String(input.bookingId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        readDeposit(application, context, String(input.bookingId)),
      );
    },
  },
  {
    name: 'WaiveDeposit',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT(
      'bookingId',
      'The booking whose deposit the host side keeps the event without',
      'waiver',
    ),
    output: answer(GetDepositResSchema as unknown as Answers),
    command: input =>
      WaiveDepositCommandEvent.set({ bookingId: String(input.bookingId), approvalId: str(input.approvalId) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(input, _result, context, application) {
      return readDeposit(application, context, String(input.bookingId));
    },
  },
  // How the host is paid.
  {
    name: 'OpenPayoutAccount',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: NOTHING,
    output: answer(GetPayoutAccountResSchema as unknown as Answers),
    command: () => OpenPayoutAccountCommandEvent.set({}),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application.getModule('Payments').getQuery(GetPayoutAccountQueryHandler).handle(undefined, context),
      );
    },
  },
  {
    name: 'SetPayoutSchedule',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: SetPayoutScheduleBodySchema as unknown as JsonSchema,
    output: answer(GetPayoutScheduleResSchema as unknown as Answers),
    command: input =>
      SetPayoutScheduleCommandEvent.set({ schedule: String(input.schedule), weekday: str(input.weekday) ?? null }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application.getModule('Payments').getQuery(GetPayoutScheduleQueryHandler).handle(undefined, context),
      );
    },
  },
  query(
    'GetPayoutAccount',
    'Payments',
    NOTHING,
    GetPayoutAccountResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetPayoutAccountQueryHandler).handle(undefined, context),
  ),
  query(
    'GetPayoutSchedule',
    'Payments',
    NOTHING,
    GetPayoutScheduleResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetPayoutScheduleQueryHandler).handle(undefined, context),
  ),
  query(
    'GetMyPayouts',
    'Payments',
    NOTHING,
    GetMyPayoutsResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetMyPayoutsQueryHandler).handle(undefined, context),
  ),
  query(
    'GetBankDetails',
    'Payments',
    NOTHING,
    GetBankDetailsResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetBankDetailsQueryHandler).handle(undefined, context),
  ),
  // The stored intention of setting the bank details (ADR 100): proposed, read, applied on the person's approval.
  {
    name: 'ProposeBankDetails',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: ProposeBankDetailsBodySchema as unknown as JsonSchema,
    output: answer(GetBankDetailsProposalResSchema as unknown as Answers),
    command: input => ProposeBankDetailsCommandEvent.set({ iban: String(input.iban), holder: String(input.holder) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result =>
        application
          .getModule('Payments')
          .getQuery(GetBankDetailsProposalQueryHandler)
          .handle({ proposalId: (result as { id: string }).id }, context),
      );
    },
  },
  query(
    'GetBankDetailsProposal',
    'Payments',
    ONE('proposalId'),
    GetBankDetailsProposalResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Payments')
        .getQuery(GetBankDetailsProposalQueryHandler)
        .handle({ proposalId: String(input.proposalId) }, context),
  ),
  {
    name: 'ApplyBankDetailsProposal',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    approvable: true,
    input: APPROVED_ACTION_INPUT(
      'proposalId',
      'The proposal of bank details to apply, from propose_bank_details',
      'change of bank details',
    ),
    output: answer(GetBankDetailsResSchema as unknown as Answers),
    command: input =>
      ApplyBankDetailsProposalCommandEvent.set({
        proposalId: String(input.proposalId),
        approvalId: str(input.approvalId),
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, result => this.answer!(input, result, context, application));
    },
    async answer(_input, _result, context, application) {
      return application.getModule('Payments').getQuery(GetBankDetailsQueryHandler).handle(undefined, context);
    },
  },
  query(
    'GetMyEarnings',
    'Payments',
    GetMyEarningsQuerySchema as unknown as JsonSchema,
    GetMyEarningsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Payments')
        .getQuery(GetMyEarningsQueryHandler)
        .handle({ year: String(input.year), currency: str(input.currency) }, context)
        .then(items),
  ),
  query(
    'GetMyStatement',
    'Payments',
    GetMyStatementQuerySchema as unknown as JsonSchema,
    GetMyStatementResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Payments')
        .getQuery(GetMyStatementQueryHandler)
        .handle({ from: String(input.from), to: String(input.to), currency: str(input.currency) }, context),
  ),
  query(
    'GetTouristTaxCollected',
    'Payments',
    GetTouristTaxQuerySchema as unknown as JsonSchema,
    GetTouristTaxResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Payments')
        .getQuery(GetTouristTaxCollectedQueryHandler)
        .handle({ month: String(input.month) }, context)
        .then(items),
  ),
  // The reviews a host answers and writes. The routes schematise no answer, so the tools answer the read model as it is.
  {
    name: 'ReplyToReview',
    kind: 'command',
    context: 'Reviews',
    anonymous: false,
    idempotent: false,
    input: withId('reviewId', ReplyBodySchema as unknown as JsonSchema),
    output: DONE('reviewId'),
    command: input => ReplyToReviewCommandEvent.set({ reviewId: String(input.reviewId), text: String(input.text) }),
    async run(input, context) {
      return publishThen(this.command!, input, context, done({ reviewId: input.reviewId }));
    },
  },
  {
    name: 'ReportReview',
    kind: 'command',
    context: 'Reviews',
    anonymous: false,
    idempotent: false,
    input: withId('reviewId', ReportBodySchema as unknown as JsonSchema),
    output: DONE('reviewId'),
    command: input => ReportReviewCommandEvent.set({ reviewId: String(input.reviewId), reason: String(input.reason) }),
    async run(input, context) {
      return publishThen(this.command!, input, context, done({ reviewId: input.reviewId }));
    },
  },
  {
    name: 'ReviewGuest',
    kind: 'command',
    context: 'Reviews',
    anonymous: false,
    idempotent: false,
    input: withId('bookingId', GuestReviewBodySchema as unknown as JsonSchema),
    command: input =>
      ReviewGuestCommandEvent.set({
        bookingId: String(input.bookingId),
        rating: input.rating as number,
        comment: String(input.comment),
        appreciation: typeof input.appreciation === 'string' ? input.appreciation : null,
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application
          .getModule('Reviews')
          .getQuery(GetBookingReviewsQueryHandler)
          .handle({ bookingId: String(input.bookingId) }, context),
      );
    },
  },
  query('GetBookingReviews', 'Reviews', ONE('bookingId'), undefined, (input, context, application) =>
    application
      .getModule('Reviews')
      .getQuery(GetBookingReviewsQueryHandler)
      .handle({ bookingId: String(input.bookingId) }, context),
  ),
  query('GetGuestReviews', 'Reviews', ONE('travellerId'), undefined, (input, context, application) =>
    application
      .getModule('Reviews')
      .getQuery(GetGuestReviewsQueryHandler)
      .handle({ travellerId: String(input.travellerId) }, context)
      .then(result =>
        result.isFailure() ? result : Result.ok(Array.isArray(result.data) ? { items: result.data } : result.data),
      ),
  ),
  // The claims a host answers.
  {
    // Answered at once, as the route is: the claim as it stands afterwards.
    name: 'AnswerClaim',
    kind: 'command',
    context: 'Support',
    anonymous: false,
    idempotent: false,
    input: withId('claimId', AnswerClaimBodySchema as unknown as JsonSchema),
    output: answer(GetClaimResSchema as unknown as Answers),
    command: input => AnswerClaimCommandEvent.set({ claimId: String(input.claimId), text: String(input.text) }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application
          .getModule('Support')
          .getQuery(GetClaimQueryHandler)
          .handle({ id: String(input.claimId) }, context),
      );
    },
  },
  query(
    'GetBookingClaims',
    'Support',
    ONE('bookingId'),
    ListClaimsResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Support')
        .getQuery(GetBookingClaimsQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context)
        .then(items),
  ),
  query('GetClaim', 'Support', ONE('claimId'), GetClaimResSchema as unknown as Answers, (input, context, application) =>
    application
      .getModule('Support')
      .getQuery(GetClaimQueryHandler)
      .handle({ id: String(input.claimId) }, context),
  ),
  // The account, read.
  query(
    'GetMyAccount',
    'Accounts',
    NOTHING,
    GetMyAccountResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Accounts').getQuery(GetMyAccountQueryHandler).handle(undefined, context),
  ),
  query(
    'GetTraderInformation',
    'Accounts',
    NOTHING,
    GetTraderResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Accounts').getQuery(GetTraderInformationQueryHandler).handle(undefined, context),
  ),
  // A professional host's trader information (request 78), with the consumer mediator it adheres to (terms, article 6.9): declared,
  // or declared again to change it, it is read back as travellers see it on the host's listings; cleared, the host is private again.
  {
    name: 'DeclareTraderInformation',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    input: DeclareTraderBodySchema as unknown as JsonSchema,
    output: answer(GetTraderResSchema as unknown as Answers),
    command: input => {
      const mediator = input.mediator as { name?: unknown; website?: unknown } | null | undefined;
      return DeclareTraderInformationCommandEvent.set({
        legalName: String(input.legalName),
        registrationNumber: String(input.registrationNumber),
        address: String(input.address),
        mediator: mediator ? { name: String(mediator.name), website: String(mediator.website) } : null,
      });
    },
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application.getModule('Accounts').getQuery(GetTraderInformationQueryHandler).handle(undefined, context),
      );
    },
  },
  {
    name: 'ClearTraderInformation',
    kind: 'command',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    input: NOTHING,
    output: { type: 'object', required: ['done'], properties: { done: { type: 'boolean' } } },
    command: () => ClearTraderInformationCommandEvent.set({}),
    async run(input, context) {
      return publishThen(this.command!, input, context, done({}));
    },
  },
  query(
    'GetMyOrganisations',
    'Accounts',
    NOTHING,
    GetMyOrganisationsResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Accounts').getQuery(GetMyOrganisationsQueryHandler).handle(undefined, context).then(items),
  ),
  query(
    'GetOrganisation',
    'Accounts',
    ONE('organisationId'),
    GetOrganisationResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Accounts')
        .getQuery(GetOrganisationQueryHandler)
        .handle({ organisationId: String(input.organisationId) }, context),
  ),
  query(
    'GetNoticePreferences',
    'Notifications',
    NOTHING,
    GetNoticePreferencesResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Notifications').getQuery(GetNoticePreferencesQueryHandler).handle({}, context),
  ),
  // The host's invoice to the traveller, and the details it is issued under (ADR 149).
  query(
    'GetInvoice',
    'Payments',
    ONE('bookingId'),
    GetInvoiceResSchema as unknown as Answers,
    (input, context, application) =>
      application
        .getModule('Payments')
        .getQuery(GetInvoiceQueryHandler)
        .handle({ bookingId: String(input.bookingId) }, context),
  ),
  {
    name: 'RequestInvoice',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: withId('bookingId', RequestInvoiceBodySchema as unknown as JsonSchema),
    output: answer(GetInvoiceResSchema as unknown as Answers),
    command: input => {
      const billedTo = (input.billedTo ?? {}) as Record<string, unknown>;
      return RequestInvoiceCommandEvent.set({
        bookingId: String(input.bookingId),
        billedTo: {
          kind: String(billedTo.kind),
          name: String(billedTo.name),
          address: String(billedTo.address),
          vatNumber: str(billedTo.vatNumber) ?? null,
        },
      });
    },
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application
          .getModule('Payments')
          .getQuery(GetInvoiceQueryHandler)
          .handle({ bookingId: String(input.bookingId) }, context),
      );
    },
  },
  {
    name: 'CorrectInvoice',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: withId('bookingId', CorrectInvoiceBodySchema as unknown as JsonSchema),
    output: answer(GetInvoiceResSchema as unknown as Answers),
    command: input => {
      const billedTo = (input.billedTo ?? {}) as Record<string, unknown>;
      return CorrectInvoiceCommandEvent.set({
        bookingId: String(input.bookingId),
        billedTo: {
          kind: String(billedTo.kind),
          name: String(billedTo.name),
          address: String(billedTo.address),
          vatNumber: str(billedTo.vatNumber) ?? null,
        },
      });
    },
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application
          .getModule('Payments')
          .getQuery(GetInvoiceQueryHandler)
          .handle({ bookingId: String(input.bookingId) }, context),
      );
    },
  },
  query(
    'GetIssuedInvoices',
    'Payments',
    NOTHING,
    GetIssuedInvoicesResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetIssuedInvoicesQueryHandler).handle(undefined, context).then(items),
  ),
  query(
    'GetInvoicingDetails',
    'Payments',
    NOTHING,
    GetInvoicingDetailsResSchema as unknown as Answers,
    (_input, context, application) =>
      application.getModule('Payments').getQuery(GetInvoicingDetailsQueryHandler).handle(undefined, context),
  ),
  {
    name: 'DeclareInvoicingDetails',
    kind: 'command',
    context: 'Payments',
    anonymous: false,
    idempotent: false,
    input: DeclareInvoicingDetailsBodySchema as unknown as JsonSchema,
    output: answer(GetInvoicingDetailsResSchema as unknown as Answers),
    command: input =>
      DeclareInvoicingDetailsCommandEvent.set({
        name: String(input.name),
        address: String(input.address),
        registrationNumber: str(input.registrationNumber) ?? null,
        vatNumber: str(input.vatNumber) ?? null,
        vatMention: str(input.vatMention) ?? null,
      }),
    async run(input, context, application) {
      return publishThen(this.command!, input, context, () =>
        application.getModule('Payments').getQuery(GetInvoicingDetailsQueryHandler).handle(undefined, context),
      );
    },
  },
];
