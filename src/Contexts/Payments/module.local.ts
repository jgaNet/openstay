import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ApplyBankDetailsProposalCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyBankDetailsProposal/ApplyBankDetailsProposalCommandEvent';
import { ApplyBankDetailsProposalCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyBankDetailsProposal/ApplyBankDetailsProposalCommandHandler';
import { ProposeBankDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/ProposeBankDetails/ProposeBankDetailsCommandEvent';
import { ProposeBankDetailsCommandHandler } from '@Contexts/Payments/Application/Commands/ProposeBankDetails/ProposeBankDetailsCommandHandler';
import { SetBankDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/SetBankDetails/SetBankDetailsCommandEvent';
import { SetBankDetailsCommandHandler } from '@Contexts/Payments/Application/Commands/SetBankDetails/SetBankDetailsCommandHandler';
import { GetBankDetailsProposalQueryHandler } from '@Contexts/Payments/Application/Queries/GetBankDetailsProposal/GetBankDetailsProposalQueryHandler';
import { GetBankDetailsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBankDetails/GetBankDetailsQueryHandler';
import { GetPaymentInstructionsQueryHandler } from '@Contexts/Payments/Application/Queries/GetPaymentInstructions/GetPaymentInstructionsQueryHandler';
import { PostgresBankDetailsProposalQueries } from '@Contexts/Payments/Infrastructure/PostgresBankDetailsProposalQueries';
import { PostgresBankDetailsProposals } from '@Contexts/Payments/Infrastructure/PostgresBankDetailsProposals';
import { PostgresBankDetails } from '@Contexts/Payments/Infrastructure/PostgresBankDetails';
import { PostgresBankDetailsQueries } from '@Contexts/Payments/Infrastructure/PostgresBankDetailsQueries';
import { ReleaseProviderRequestCommandEvent } from '@Contexts/Payments/Application/Commands/ReleaseProviderRequest/ReleaseProviderRequestCommandEvent';
import { ReleaseProviderRequestCommandHandler } from '@Contexts/Payments/Application/Commands/ReleaseProviderRequest/ReleaseProviderRequestCommandHandler';
import { GetProviderRequestsInFlightQueryHandler } from '@Contexts/Payments/Application/Queries/GetProviderRequestsInFlight/GetProviderRequestsInFlightQueryHandler';
import { ProviderRequestReleasedHandler } from '@Contexts/Payments/Application/Events/ProviderRequestReleasedHandler';
import { ProviderRequestReleasedEvent } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequestEvents';
import { PostgresProviderRequests } from '@Contexts/Payments/Infrastructure/PostgresProviderRequests';
import { PausePayoutsCommandEvent } from '@Contexts/Payments/Application/Commands/PausePayouts/PausePayoutsCommandEvent';
import { PausePayoutsCommandHandler } from '@Contexts/Payments/Application/Commands/PausePayouts/PausePayoutsCommandHandler';
import { ResumePayoutsCommandEvent } from '@Contexts/Payments/Application/Commands/ResumePayouts/ResumePayoutsCommandEvent';
import { ResumePayoutsCommandHandler } from '@Contexts/Payments/Application/Commands/ResumePayouts/ResumePayoutsCommandHandler';
import { GetPayoutStatusQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutStatus/GetPayoutStatusQueryHandler';
import { PayoutsPausedHandler } from '@Contexts/Payments/Application/Events/PayoutsPausedHandler';
import { PayoutsResumedHandler } from '@Contexts/Payments/Application/Events/PayoutsResumedHandler';
import { PayoutsPausedEvent, PayoutsResumedEvent } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseEvents';
import { PostgresPayoutPause } from '@Contexts/Payments/Infrastructure/PostgresPayoutPause';
import { PostgresPayoutPauseQueries } from '@Contexts/Payments/Infrastructure/PostgresPayoutPauseQueries';
import { Clock } from '@SharedKernel/Application/Clock';
import { SendTransferProofCommandEvent } from '@Contexts/Payments/Application/Commands/SendTransferProof/SendTransferProofCommandEvent';
import { SendTransferProofCommandHandler } from '@Contexts/Payments/Application/Commands/SendTransferProof/SendTransferProofCommandHandler';
import { ConfirmTransferCommandEvent } from '@Contexts/Payments/Application/Commands/ConfirmTransfer/ConfirmTransferCommandEvent';
import { ConfirmTransferCommandHandler } from '@Contexts/Payments/Application/Commands/ConfirmTransfer/ConfirmTransferCommandHandler';
import { ContestTransferCommandEvent } from '@Contexts/Payments/Application/Commands/ContestTransfer/ContestTransferCommandEvent';
import { ContestTransferCommandHandler } from '@Contexts/Payments/Application/Commands/ContestTransfer/ContestTransferCommandHandler';
import { GetTransferProofQueryHandler } from '@Contexts/Payments/Application/Queries/GetTransferProof/GetTransferProofQueryHandler';
import { TransferProofSentHandler } from '@Contexts/Payments/Application/Events/TransferProofSentHandler';
import { PaymentStartedHandler } from '@Contexts/Payments/Application/Events/PaymentStartedHandler';
import { PaymentFailedHandler } from '@Contexts/Payments/Application/Events/PaymentFailedHandler';
import { TransferContestedHandler } from '@Contexts/Payments/Application/Events/TransferContestedHandler';
import { PostgresTransferProofFiles } from '@Contexts/Payments/Infrastructure/PostgresTransferProofFiles';
import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { ApplyProviderEventEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandHandler';
import { ApplyPayoutEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventEventCommandEvent';
import { ApplyPayoutEventEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventEventCommandHandler';
import { ApplyPaymentEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventEventCommandEvent';
import { ApplyPaymentEventEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventEventCommandHandler';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { RequestOwedPayoutsCommandEvent } from '@Contexts/Payments/Application/Commands/RequestOwedPayouts/RequestOwedPayoutsCommandEvent';
import { RequestOwedPayoutsCommandHandler } from '@Contexts/Payments/Application/Commands/RequestOwedPayouts/RequestOwedPayoutsCommandHandler';
import { OpenPayoutAccountCommandHandler } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandHandler';
import { SetPayoutScheduleCommandEvent } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandEvent';
import { SetPayoutScheduleCommandHandler } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandHandler';
import { GetPayoutScheduleQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutSchedule/GetPayoutScheduleQueryHandler';
import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { DeclarePaidDirectlyCommandHandler } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandHandler';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { PayBookingCommandHandler } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandHandler';
import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';
import { RefundBookingCommandHandler } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandHandler';
import { RequestOwedRefundsCommandEvent } from '@Contexts/Payments/Application/Commands/RequestOwedRefunds/RequestOwedRefundsCommandEvent';
import { RequestOwedRefundsCommandHandler } from '@Contexts/Payments/Application/Commands/RequestOwedRefunds/RequestOwedRefundsCommandHandler';
import { BookingAcceptedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/BookingAcceptedIntegrationEventHandler';
import { BookingLapsedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/BookingLapsedIntegrationEventHandler';
import { BookingCancelledIntegrationEventHandler } from '@Contexts/Payments/Application/Events/BookingCancelledIntegrationEventHandler';
import { ClaimRefundDecidedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/ClaimRefundDecidedIntegrationEventHandler';
import {
  ClaimDecidedIntegrationEvent,
  ClaimOpenedIntegrationEvent,
  ClaimRefundDecidedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';
import { ArrivalConfirmedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/ArrivalConfirmedIntegrationEventHandler';
import { ClaimOpenedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/ClaimOpenedIntegrationEventHandler';
import { ClaimDecidedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/ClaimDecidedIntegrationEventHandler';
import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingDatesChangedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/BookingDatesChangedIntegrationEventHandler';
import { PaymentDeclaredHandler } from '@Contexts/Payments/Application/Events/PaymentDeclaredHandler';
import { PaymentSucceededHandler } from '@Contexts/Payments/Application/Events/PaymentSucceededHandler';
import { GetBookingRefundsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingRefunds/GetBookingRefundsQueryHandler';
import { GetRefundPreviewQueryHandler } from '@Contexts/Payments/Application/Queries/GetRefundPreview/GetRefundPreviewQueryHandler';
import { GetBookingPaymentQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingPayment/GetBookingPaymentQueryHandler';
import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { GetMyPayoutsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyPayouts/GetMyPayoutsQueryHandler';
import { GetMyStatementQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyStatement/GetMyStatementQueryHandler';
import { GetMyEarningsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyEarnings/GetMyEarningsQueryHandler';
import { PostgresEarningsQueries } from '@Contexts/Payments/Infrastructure/PostgresEarningsQueries';
import { GetTouristTaxCollectedQueryHandler } from '@Contexts/Payments/Application/Queries/GetTouristTaxCollected/GetTouristTaxCollectedQueryHandler';
import { ITouristTaxLedger } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';
import { PostgresTouristTaxLedger } from '@Contexts/Payments/Infrastructure/PostgresTouristTaxLedger';
import { PostgresTouristTaxQueries } from '@Contexts/Payments/Infrastructure/PostgresTouristTaxQueries';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { GetPayoutSessionQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutSession/GetPayoutSessionQueryHandler';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { ReconcileQueryHandler } from '@Contexts/Payments/Application/Queries/Reconcile/ReconcileQueryHandler';
import { PostgresLedgerMovements } from '@Contexts/Payments/Infrastructure/PostgresLedgerMovements';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IListingVerification } from '@Contexts/Payments/Application/Ports/IListingVerification';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { IProviderWebhooks } from '@Contexts/Payments/Application/Ports/IProviderWebhooks';
import {
  PaymentDeclaredEvent,
  PaymentSucceededEvent,
  TransferContestedEvent,
  TransferProofSentEvent,
  PaymentStartedEvent,
  PaymentFailedEvent,
} from '@Contexts/Payments/Domain/Payment/PaymentEvents';
import { PostgresProviderEvents } from '@Contexts/Payments/Infrastructure/PostgresProviderEvents';
import { PostgresPayoutAccountQueries } from '@Contexts/Payments/Infrastructure/PostgresPayoutAccountQueries';
import { PostgresStatementLedger } from '@Contexts/Payments/Infrastructure/PostgresStatementLedger';
import { PostgresStatementQueries } from '@Contexts/Payments/Infrastructure/PostgresStatementQueries';
import { PostgresPayoutQueries } from '@Contexts/Payments/Infrastructure/PostgresPayoutQueries';
import { PostgresPaymentQueries } from '@Contexts/Payments/Infrastructure/PostgresPaymentQueries';
import { PostgresPayoutAccounts } from '@Contexts/Payments/Infrastructure/PostgresPayoutAccounts';
import { PostgresPayouts } from '@Contexts/Payments/Infrastructure/PostgresPayouts';
import { PostgresHostDebts } from '@Contexts/Payments/Infrastructure/PostgresHostDebts';
import { PostgresPayments } from '@Contexts/Payments/Infrastructure/PostgresPayments';
import { GetMyReceiptsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyReceipts/GetMyReceiptsQueryHandler';
import { PostgresReceipts } from '@Contexts/Payments/Infrastructure/PostgresReceipts';
import { PostgresReceiptNumbers } from '@Contexts/Payments/Infrastructure/PostgresReceiptNumbers';
import { DeclareInvoicingDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/DeclareInvoicingDetails/DeclareInvoicingDetailsCommandEvent';
import { DeclareInvoicingDetailsCommandHandler } from '@Contexts/Payments/Application/Commands/DeclareInvoicingDetails/DeclareInvoicingDetailsCommandHandler';
import { CorrectInvoiceCommandEvent } from '@Contexts/Payments/Application/Commands/CorrectInvoice/CorrectInvoiceCommandEvent';
import { CorrectInvoiceCommandHandler } from '@Contexts/Payments/Application/Commands/CorrectInvoice/CorrectInvoiceCommandHandler';
import { RequestInvoiceCommandEvent } from '@Contexts/Payments/Application/Commands/RequestInvoice/RequestInvoiceCommandEvent';
import { RequestInvoiceCommandHandler } from '@Contexts/Payments/Application/Commands/RequestInvoice/RequestInvoiceCommandHandler';
import { InvoiceAwaitingHostHandler } from '@Contexts/Payments/Application/Events/InvoiceAwaitingHostHandler';
import { InvoiceIssuedHandler } from '@Contexts/Payments/Application/Events/InvoiceIssuedHandler';
import { IPasswordConfirmations } from '@Contexts/Payments/Application/Ports/IPasswordConfirmations';
import { BankDetailsSetHandler } from '@Contexts/Payments/Application/Events/BankDetailsSetHandler';
import { HostDebtIncurredHandler } from '@Contexts/Payments/Application/Events/HostDebtIncurredHandler';
import { HostDebtIncurredEvent } from '@Contexts/Payments/Domain/HostDebt/HostDebtEvents';
import { BankDetailsSetEvent } from '@Contexts/Payments/Domain/BankDetails/BankDetailsEvents';
import { InvoicingDetailsDeclaredHandler } from '@Contexts/Payments/Application/Events/InvoicingDetailsDeclaredHandler';
import { RefundSucceededHandler } from '@Contexts/Payments/Application/Events/RefundSucceededHandler';
import { IStayInvoiceLines } from '@Contexts/Payments/Application/Ports/IStayInvoiceLines';
import { GetInvoiceQueryHandler } from '@Contexts/Payments/Application/Queries/GetInvoice/GetInvoiceQueryHandler';
import { GetInvoicingDetailsQueryHandler } from '@Contexts/Payments/Application/Queries/GetInvoicingDetails/GetInvoicingDetailsQueryHandler';
import { GetIssuedInvoicesQueryHandler } from '@Contexts/Payments/Application/Queries/GetIssuedInvoices/GetIssuedInvoicesQueryHandler';
import { InvoiceAwaitingHostEvent, InvoiceIssuedEvent } from '@Contexts/Payments/Domain/Invoice/InvoiceEvents';
import { InvoicingDetailsDeclaredEvent } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetailsEvents';
import { RefundSucceededEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';
import { PostgresInvoiceNumbers } from '@Contexts/Payments/Infrastructure/PostgresInvoiceNumbers';
import { PostgresInvoices } from '@Contexts/Payments/Infrastructure/PostgresInvoices';
import { PostgresInvoicingDetails } from '@Contexts/Payments/Infrastructure/PostgresInvoicingDetails';
import { ApplyProviderDonationEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationEvent/ApplyProviderDonationEventEventCommandEvent';
import { ApplyProviderDonationEventEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationEvent/ApplyProviderDonationEventEventCommandHandler';
import { DonationPaymentSucceededHandler } from '@Contexts/Payments/Application/Events/DonationPaymentSucceededHandler';
import { DonationPaymentFailedHandler } from '@Contexts/Payments/Application/Events/DonationPaymentFailedHandler';
import { DonationPledgedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/DonationPledgedIntegrationEventHandler';
import { DonationPledgedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';
import {
  DonationPaymentFailedEvent,
  DonationPaymentSucceededEvent,
} from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentEvents';
import { PostgresDonationPayments } from '@Contexts/Payments/Infrastructure/PostgresDonationPayments';
import { PostgresDonationLedger } from '@Contexts/Payments/Infrastructure/PostgresDonationLedger';
import { ApplyProviderDonationSubscriptionEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationSubscriptionEvent/ApplyProviderDonationSubscriptionEventEventCommandEvent';
import { ApplyProviderDonationSubscriptionEventEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderDonationSubscriptionEvent/ApplyProviderDonationSubscriptionEventEventCommandHandler';
import { MonthlyDonationPledgedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/MonthlyDonationPledgedIntegrationEventHandler';
import { MonthlyDonationStoppedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/MonthlyDonationStoppedIntegrationEventHandler';
import { MonthlyDonationAmountChangedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/MonthlyDonationAmountChangedIntegrationEventHandler';
import { DonationSubscriptionChargedHandler } from '@Contexts/Payments/Application/Events/DonationSubscriptionChargedHandler';
import { DonationSubscriptionLapsedHandler } from '@Contexts/Payments/Application/Events/DonationSubscriptionLapsedHandler';
import {
  DonationSubscriptionChargedEvent,
  DonationSubscriptionLapsedEvent,
} from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionEvents';
import { PostgresDonationSubscriptions } from '@Contexts/Payments/Infrastructure/PostgresDonationSubscriptions';
import { VerifyCardCommandEvent } from '@Contexts/Payments/Application/Commands/VerifyCard/VerifyCardCommandEvent';
import { VerifyCardCommandHandler } from '@Contexts/Payments/Application/Commands/VerifyCard/VerifyCardCommandHandler';
import { ApplyCardCheckEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyCardCheckEvent/ApplyCardCheckEventEventCommandEvent';
import { ApplyCardCheckEventEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyCardCheckEvent/ApplyCardCheckEventEventCommandHandler';
import { GetCardCheckQueryHandler } from '@Contexts/Payments/Application/Queries/GetCardCheck/GetCardCheckQueryHandler';
import { PostgresCardCheckQueries, PostgresCardChecks } from '@Contexts/Payments/Infrastructure/PostgresCardChecks';
import { PostgresDepositQueries, PostgresDeposits } from '@Contexts/Payments/Infrastructure/PostgresDeposits';
import { HoldDepositsCommandEvent } from '@Contexts/Payments/Application/Commands/HoldDeposits/HoldDepositsCommandEvent';
import { HoldDepositsCommandHandler } from '@Contexts/Payments/Application/Commands/HoldDeposits/HoldDepositsCommandHandler';
import { ReleaseDepositsCommandEvent } from '@Contexts/Payments/Application/Commands/ReleaseDeposits/ReleaseDepositsCommandEvent';
import { ReleaseDepositsCommandHandler } from '@Contexts/Payments/Application/Commands/ReleaseDeposits/ReleaseDepositsCommandHandler';
import { RetryDepositHoldCommandEvent } from '@Contexts/Payments/Application/Commands/RetryDepositHold/RetryDepositHoldCommandEvent';
import { RetryDepositHoldCommandHandler } from '@Contexts/Payments/Application/Commands/RetryDepositHold/RetryDepositHoldCommandHandler';
import { WaiveDepositCommandEvent } from '@Contexts/Payments/Application/Commands/WaiveDeposit/WaiveDepositCommandEvent';
import { WaiveDepositCommandHandler } from '@Contexts/Payments/Application/Commands/WaiveDeposit/WaiveDepositCommandHandler';
import { GetDepositQueryHandler } from '@Contexts/Payments/Application/Queries/GetDeposit/GetDepositQueryHandler';
import { BookingAcceptedDepositHandler } from '@Contexts/Payments/Application/Events/BookingAcceptedDepositHandler';
import { BookingCancelledDepositHandler } from '@Contexts/Payments/Application/Events/BookingCancelledDepositHandler';
import { BookingLapsedDepositHandler } from '@Contexts/Payments/Application/Events/BookingLapsedDepositHandler';
import { ClaimOpenedDepositHandler } from '@Contexts/Payments/Application/Events/ClaimOpenedDepositHandler';
import { DepositCaptureDecidedHandler } from '@Contexts/Payments/Application/Events/DepositCaptureDecidedHandler';
import { DepositHoldFailedHandler } from '@Contexts/Payments/Application/Events/DepositHoldFailedHandler';
import { DepositHoldFailedEvent } from '@Contexts/Payments/Domain/Deposit/DepositEvents';
import { DepositCaptureDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';
import {
  MonthlyDonationAmountChangedIntegrationEvent,
  MonthlyDonationPledgedIntegrationEvent,
  MonthlyDonationStoppedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';
import { PostgresPaymentFailures } from '@Contexts/Payments/Infrastructure/PostgresPaymentFailures';
import { PostgresProviderFees } from '@Contexts/Payments/Infrastructure/PostgresProviderFees';
import { PostgresDirectPayments } from '@Contexts/Payments/Infrastructure/PostgresDirectPayments';
import { PostgresPaymentCostsQueries } from '@Contexts/Payments/Infrastructure/PostgresPaymentCostsQueries';
import { GetPaymentCostsQueryHandler } from '@Contexts/Payments/Application/Queries/GetPaymentCosts/GetPaymentCostsQueryHandler';
import { GetHostsReportQueryHandler } from '@Contexts/Payments/Application/Queries/GetHostsReport/GetHostsReportQueryHandler';
import { PostgresHostsReportQueries } from '@Contexts/Payments/Infrastructure/PostgresHostsReportQueries';
import { IStayNights } from '@Contexts/Payments/Application/Ports/IStayNights';
import { IBookingTotals } from '@Contexts/Payments/Application/Ports/IBookingTotals';
import { ITestHosts } from '@Contexts/Payments/Application/Ports/ITestHosts';
import { IListingCountries } from '@Contexts/Payments/Application/Ports/IListingCountries';
import { IExchangeRates } from '@Contexts/Payments/Application/Ports/IExchangeRates';
import { IProviderFeeQueries } from '@Contexts/Payments/Domain/ProviderFee/Ports/IProviderFeeQueries';
import { PostgresReceiptQueries } from '@Contexts/Payments/Infrastructure/PostgresReceiptQueries';
import {
  ArrivalConfirmedIntegrationEvent,
  BookingAcceptedIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingDatesChangedIntegrationEvent,
  BookingCancelledIntegrationEvent,
  BookingLapsedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { ApprovalGrantedIntegrationEventHandler } from '@Contexts/Payments/Application/Events/ApprovalGrantedIntegrationEventHandler';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

/**
 * The Payments context, wired to the database and to the payment provider (docs/adr/0031). `hosts` answers whether an account
 * is a host: the composition root gives the adapter over Accounts' read model. `provider` is the one provider Akoste works
 * with, or a refusal when the server has none. `webhooks` reads that provider's webhooks into Akoste's events (docs/brief.md §4.7, ADR 31); one
 * whose signature does not hold is never accepted. A booking's payment is due from the moment it is confirmed or its request accepted, follows the booking's
 * total while it is due, and is paid when the provider says so (ADR 32). A booking that lapses is marked, and a payment that then
 * succeeds for it is refunded in full: a sweep asks the provider for each owed refund until it accepts (ADR 34). A host is paid per booking,
 * or weekly on a weekday (ADR 49): the schedule is kept on the payout account, and the sweep pays by it. `administrators` answers
 * whether the caller is an administrator, who alone reconciles the provider's transactions with the ledger (ADR 41). It returns the module,
 * and the webhooks the routes of the webhook read. A host sets the bank details they are paid on directly, and the traveller of a booking
 * whose payment is due reads them with the booking's reference; `clock` is Akoste's time, which says whether the IBAN changed recently (ADR 72).
 * The traveller of a due booking sends a proof of a direct transfer, which the host side confirms (the payment is then declared) or
 * contests; `transferConfirmDays` (`TRANSFER_CONFIRM_DAYS`) is how long, on `clock`, before an unanswered proof reads unconfirmed (feature 73).
 * The instructions and the proof are offered on a listing an administrator verified and on no other: `listingVerification` answers whether
 * the booking's listing is, and whether a host has one, from Listings' read model (feature trusted-direct-transfer).
 * A monthly donation pledged in Sustainability opens a subscription at the provider; its stop and its new amount are asked of the
 * provider in turn, and the provider's months taken and its give-up are said back to Sustainability (ADR 139).
 * `testHosts` answers whether a host is a test account, whose listings are never paid by card (ADR 212).
 */
export function paymentsWiring(
  database: PostgresDatabase,
  hosts: IHosts,
  listingActors: IListingActors,
  stayNights: IStayNights,
  stayInvoiceLines: IStayInvoiceLines,
  listingCountries: IListingCountries,
  listingVerification: IListingVerification,
  exchangeRates: IExchangeRates,
  administrators: IAdministrators,
  provider: IPaymentProvider,
  webhooks: IProviderWebhooks,
  clock: Clock,
  transferConfirmDays: number,
  approvals: IApprovals,
  passwords: IPasswordConfirmations,
  bookingTotals: IBookingTotals,
  testHosts: ITestHosts,
): { module: Module; webhooks: IProviderWebhooks; providerFeeQueries: IProviderFeeQueries } {
  const accounts = new PostgresPayoutAccounts(database);
  const accountQueries = new PostgresPayoutAccountQueries(database);
  const payments = new PostgresPayments(database);
  const payouts = new PostgresPayouts(database);
  const hostDebts = new PostgresHostDebts(database);
  // Whether payouts are paused is one fact in the store every server shares, read by the sweep in its own transaction (feature 100, ADR 98).
  const pauses = new PostgresPayoutPause(database);
  // The journal of the requests sent to the provider under a key, which the Stripe client writes (ADR 206): read here as the requests
  // an administrator reconciles and releases.
  const providerRequests = new PostgresProviderRequests(database);
  const payoutQueries = new PostgresPayoutQueries(database);
  const providerEvents = new PostgresProviderEvents(database);
  const ledger: IStatementLedger = new PostgresStatementLedger(database);
  const taxLedger: ITouristTaxLedger = new PostgresTouristTaxLedger(database);
  const receipts = new PostgresReceipts(database);
  const receiptNumbers = new PostgresReceiptNumbers(database);
  const donations = new PostgresDonationPayments(database);
  const donationLedger = new PostgresDonationLedger(database);
  const donationSubscriptions = new PostgresDonationSubscriptions(database);
  const cardChecks = new PostgresCardChecks(database);
  // The event venues' deposits, held on the traveller's verified card around the event (the event-venues storm).
  const deposits = new PostgresDeposits(database);
  // The provider's fees, kept at Akoste's clock for the transparency figures (feature 82, ADR 83).
  const providerFees = new PostgresProviderFees(database);
  // The bookings declared paid directly, kept at Akoste's clock for the payment costs (feature 83, ADR 84).
  const directPayments = new PostgresDirectPayments(database);

  const proofFiles = new PostgresTransferProofFiles(database);
  const paymentQueries = new PostgresPaymentQueries(database, clock, transferConfirmDays);

  const bankDetails = new PostgresBankDetails(database);
  const bankDetailsQueries = new PostgresBankDetailsQueries(database);
  const bankDetailsProposals = new PostgresBankDetailsProposals(database);
  const bankDetailsProposalQueries = new PostgresBankDetailsProposalQueries(database);

  // The host's invoices to the traveller, their sequence per host and year, and the details they are issued under (traveller invoices).
  const invoices = new PostgresInvoices(database);
  const invoiceNumbers = new PostgresInvoiceNumbers(database);
  const invoicingDetails = new PostgresInvoicingDetails(database);

  const module = new Module({
    name: 'Payments',
    commands: [
      {
        event: VerifyCardCommandEvent,
        handlers: [new VerifyCardCommandHandler(cardChecks, provider)],
      },
      {
        event: HoldDepositsCommandEvent,
        handlers: [new HoldDepositsCommandHandler(deposits, cardChecks, provider, clock)],
      },
      {
        event: ReleaseDepositsCommandEvent,
        handlers: [new ReleaseDepositsCommandHandler(deposits, accounts, provider, clock)],
      },
      {
        event: RetryDepositHoldCommandEvent,
        handlers: [new RetryDepositHoldCommandHandler(deposits, cardChecks, provider, clock)],
      },
      {
        event: WaiveDepositCommandEvent,
        handlers: [new WaiveDepositCommandHandler(deposits, listingActors, clock, approvals)],
      },
      {
        event: ApplyCardCheckEventEventCommandEvent,
        handlers: [new ApplyCardCheckEventEventCommandHandler(cardChecks, clock)],
      },
      {
        event: OpenPayoutAccountCommandEvent,
        handlers: [new OpenPayoutAccountCommandHandler(accounts, hosts, provider)],
      },
      {
        event: DeclareInvoicingDetailsCommandEvent,
        handlers: [new DeclareInvoicingDetailsCommandHandler(invoicingDetails, hosts, clock)],
      },
      {
        event: RequestInvoiceCommandEvent,
        handlers: [
          new RequestInvoiceCommandHandler(
            invoices,
            invoicingDetails,
            payments,
            stayInvoiceLines,
            invoiceNumbers,
            clock,
          ),
        ],
      },
      {
        event: CorrectInvoiceCommandEvent,
        handlers: [new CorrectInvoiceCommandHandler(invoices, invoicingDetails, invoiceNumbers, clock)],
      },
      {
        event: SetPayoutScheduleCommandEvent,
        handlers: [new SetPayoutScheduleCommandHandler(accounts, hosts)],
      },
      {
        event: SetBankDetailsCommandEvent,
        handlers: [new SetBankDetailsCommandHandler(bankDetails, hosts, clock, passwords)],
      },
      {
        event: ProposeBankDetailsCommandEvent,
        handlers: [new ProposeBankDetailsCommandHandler(bankDetailsProposals, hosts, clock)],
      },
      {
        event: ApplyBankDetailsProposalCommandEvent,
        handlers: [
          new ApplyBankDetailsProposalCommandHandler(
            bankDetailsProposals,
            bankDetails,
            hosts,
            approvals,
            clock,
            passwords,
          ),
        ],
      },
      {
        event: ApplyProviderEventEventCommandEvent,
        handlers: [new ApplyProviderEventEventCommandHandler(accounts, providerEvents)],
      },
      {
        event: ApplyPayoutEventEventCommandEvent,
        handlers: [new ApplyPayoutEventEventCommandHandler(payouts, providerEvents, ledger, clock, hostDebts)],
      },
      {
        event: ApplyPaymentEventEventCommandEvent,
        handlers: [
          new ApplyPaymentEventEventCommandHandler(
            payments,
            providerEvents,
            ledger,
            taxLedger,
            receipts,
            receiptNumbers,
            providerFees,
            clock,
            new PostgresPaymentFailures(database),
          ),
        ],
      },
      {
        event: ApplyProviderDonationEventEventCommandEvent,
        handlers: [new ApplyProviderDonationEventEventCommandHandler(donations, donationLedger, providerFees, clock)],
      },
      {
        event: ApplyProviderDonationSubscriptionEventEventCommandEvent,
        handlers: [
          new ApplyProviderDonationSubscriptionEventEventCommandHandler(
            donationSubscriptions,
            donationLedger,
            providerFees,
            clock,
          ),
        ],
      },
      {
        event: PayBookingCommandEvent,
        handlers: [new PayBookingCommandHandler(payments, provider, approvals, clock, bookingTotals, testHosts)],
      },
      {
        event: DeclarePaidDirectlyCommandEvent,
        handlers: [new DeclarePaidDirectlyCommandHandler(payments, listingActors, clock, directPayments, approvals)],
      },
      {
        event: SendTransferProofCommandEvent,
        handlers: [new SendTransferProofCommandHandler(payments, proofFiles, listingVerification, clock)],
      },
      {
        event: ConfirmTransferCommandEvent,
        handlers: [new ConfirmTransferCommandHandler(payments, listingActors, clock, directPayments, approvals)],
      },
      {
        event: ContestTransferCommandEvent,
        handlers: [new ContestTransferCommandHandler(payments, listingActors, clock)],
      },
      {
        event: RequestOwedRefundsCommandEvent,
        handlers: [new RequestOwedRefundsCommandHandler(payments, provider)],
      },
      {
        event: RefundBookingCommandEvent,
        handlers: [new RefundBookingCommandHandler(payments, payouts, listingActors, approvals, clock)],
      },
      {
        event: RequestOwedPayoutsCommandEvent,
        handlers: [
          new RequestOwedPayoutsCommandHandler(payments, payouts, accounts, provider, clock, pauses, hostDebts),
        ],
      },
      {
        event: PausePayoutsCommandEvent,
        handlers: [new PausePayoutsCommandHandler(pauses, administrators, clock)],
      },
      {
        event: ResumePayoutsCommandEvent,
        handlers: [new ResumePayoutsCommandHandler(pauses, administrators, clock)],
      },
      {
        event: ReleaseProviderRequestCommandEvent,
        handlers: [new ReleaseProviderRequestCommandHandler(providerRequests, administrators, clock)],
      },
    ],
    domainEvents: [
      {
        event: DepositHoldFailedEvent,
        handlers: [new DepositHoldFailedHandler()],
      },
      {
        event: PayoutsPausedEvent,
        handlers: [new PayoutsPausedHandler()],
      },
      {
        event: ProviderRequestReleasedEvent,
        handlers: [new ProviderRequestReleasedHandler()],
      },
      {
        event: PayoutsResumedEvent,
        handlers: [new PayoutsResumedHandler()],
      },
      {
        event: PaymentSucceededEvent,
        handlers: [new PaymentSucceededHandler()],
      },
      {
        event: PaymentDeclaredEvent,
        handlers: [new PaymentDeclaredHandler()],
      },
      {
        event: DonationPaymentSucceededEvent,
        handlers: [new DonationPaymentSucceededHandler()],
      },
      {
        event: DonationPaymentFailedEvent,
        handlers: [new DonationPaymentFailedHandler()],
      },
      {
        event: DonationSubscriptionChargedEvent,
        handlers: [new DonationSubscriptionChargedHandler()],
      },
      {
        event: DonationSubscriptionLapsedEvent,
        handlers: [new DonationSubscriptionLapsedHandler()],
      },
      {
        event: TransferProofSentEvent,
        handlers: [new TransferProofSentHandler()],
      },
      {
        event: PaymentStartedEvent,
        handlers: [new PaymentStartedHandler(clock)],
      },
      {
        event: PaymentFailedEvent,
        handlers: [new PaymentFailedHandler(clock)],
      },
      {
        event: InvoicingDetailsDeclaredEvent,
        handlers: [new InvoicingDetailsDeclaredHandler(invoices, invoicingDetails, invoiceNumbers, clock)],
      },
      {
        event: RefundSucceededEvent,
        handlers: [new RefundSucceededHandler(invoices, invoicingDetails, invoiceNumbers, clock)],
      },
      {
        event: InvoiceAwaitingHostEvent,
        handlers: [new InvoiceAwaitingHostHandler()],
      },
      {
        event: InvoiceIssuedEvent,
        handlers: [new InvoiceIssuedHandler()],
      },
      {
        event: BankDetailsSetEvent,
        handlers: [new BankDetailsSetHandler()],
      },
      {
        event: HostDebtIncurredEvent,
        handlers: [new HostDebtIncurredHandler()],
      },
      {
        event: TransferContestedEvent,
        handlers: [new TransferContestedHandler()],
      },
    ],
    integrationEvents: [
      {
        event: ApprovalGrantedIntegrationEvent,
        handlers: [new ApprovalGrantedIntegrationEventHandler(approvals, clock)],
      },
      {
        event: BookingConfirmedIntegrationEvent,
        handlers: [new BookingConfirmedIntegrationEventHandler(payments)],
      },
      {
        event: BookingAcceptedIntegrationEvent,
        handlers: [new BookingAcceptedIntegrationEventHandler(payments), new BookingAcceptedDepositHandler(deposits)],
      },
      {
        event: BookingDatesChangedIntegrationEvent,
        handlers: [new BookingDatesChangedIntegrationEventHandler(payments, clock)],
      },
      {
        event: BookingLapsedIntegrationEvent,
        handlers: [
          new BookingLapsedIntegrationEventHandler(payments, clock),
          new BookingLapsedDepositHandler(deposits, provider, clock),
        ],
      },
      {
        event: BookingCancelledIntegrationEvent,
        handlers: [
          new BookingCancelledIntegrationEventHandler(payments, clock),
          new BookingCancelledDepositHandler(deposits, provider, clock),
        ],
      },
      {
        event: DonationPledgedIntegrationEvent,
        handlers: [new DonationPledgedIntegrationEventHandler(donations, provider)],
      },
      {
        event: MonthlyDonationPledgedIntegrationEvent,
        handlers: [new MonthlyDonationPledgedIntegrationEventHandler(donationSubscriptions, provider)],
      },
      {
        event: MonthlyDonationStoppedIntegrationEvent,
        handlers: [new MonthlyDonationStoppedIntegrationEventHandler(donationSubscriptions, provider)],
      },
      {
        event: MonthlyDonationAmountChangedIntegrationEvent,
        handlers: [new MonthlyDonationAmountChangedIntegrationEventHandler(donationSubscriptions, provider)],
      },
      {
        event: ClaimRefundDecidedIntegrationEvent,
        handlers: [new ClaimRefundDecidedIntegrationEventHandler(payments, payouts, hostDebts)],
      },
      {
        event: ArrivalConfirmedIntegrationEvent,
        handlers: [new ArrivalConfirmedIntegrationEventHandler(payments)],
      },
      {
        event: ClaimOpenedIntegrationEvent,
        handlers: [new ClaimOpenedIntegrationEventHandler(payments), new ClaimOpenedDepositHandler(deposits)],
      },
      {
        event: ClaimDecidedIntegrationEvent,
        handlers: [new ClaimDecidedIntegrationEventHandler(payments)],
      },
      {
        event: DepositCaptureDecidedIntegrationEvent,
        handlers: [new DepositCaptureDecidedHandler(deposits, accounts, provider, clock)],
      },
    ],
    queries: [
      new GetPayoutAccountQueryHandler(accountQueries, hosts, provider),
      new GetPayoutSessionQueryHandler(accountQueries, hosts, provider),
      new GetCardCheckQueryHandler(new PostgresCardCheckQueries(database)),
      new GetDepositQueryHandler(new PostgresDepositQueries(database), listingActors),
      new GetPayoutScheduleQueryHandler(accountQueries, hosts),
      new GetBankDetailsQueryHandler(bankDetailsQueries, hosts, listingVerification),
      new GetBankDetailsProposalQueryHandler(bankDetailsProposalQueries, bankDetailsQueries, hosts, clock),
      new GetPaymentInstructionsQueryHandler(bankDetailsQueries, listingVerification, clock),
      new GetMyPayoutsQueryHandler(payoutQueries, hosts),
      new GetMyStatementQueryHandler(new PostgresStatementQueries(database), hosts),
      new GetMyEarningsQueryHandler(new PostgresEarningsQueries(database), hosts),
      new GetTouristTaxCollectedQueryHandler(new PostgresTouristTaxQueries(database), hosts),
      new GetBookingRefundsQueryHandler(paymentQueries, listingActors),
      new GetRefundPreviewQueryHandler(paymentQueries, listingActors),
      new GetBookingPaymentQueryHandler(paymentQueries, listingActors),
      new GetTransferProofQueryHandler(paymentQueries, listingActors),
      new ReconcileQueryHandler(new PostgresLedgerMovements(database), administrators, provider),
      new GetPaymentCostsQueryHandler(new PostgresPaymentCostsQueries(database), administrators),
      new GetHostsReportQueryHandler(
        new PostgresHostsReportQueries(database),
        stayNights,
        listingCountries,
        exchangeRates,
        administrators,
      ),
      new GetPayoutStatusQueryHandler(new PostgresPayoutPauseQueries(database), administrators),
      new GetProviderRequestsInFlightQueryHandler(providerRequests, administrators),
      new GetMyReceiptsQueryHandler(new PostgresReceiptQueries(database)),
      new GetInvoiceQueryHandler(invoices, paymentQueries, listingActors),
      new GetInvoicingDetailsQueryHandler(invoicingDetails, hosts),
      new GetIssuedInvoicesQueryHandler(invoices, hosts),
    ],
  });

  return { module, webhooks, providerFeeQueries: providerFees };
}
