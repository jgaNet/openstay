import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { Accounts } from './accounts/accounts';
import { AccountClosings } from './accounts/closing';
import { AccountSuspensions } from './accounts/suspension';
import { suspensionRoutes } from './accounts/suspension-routes';
import { checkEmailCodeTtl, DEFAULT_EMAIL_CODE_TTL_SECONDS, EmailVerifications } from './accounts/email-verification';
import { emailRoutes } from './accounts/email-routes';
import { TwoFactor } from './accounts/two-factor';
import { twoFactorRoutes } from './accounts/two-factor-routes';
import { accountRoutes } from './accounts/routes';
import { bookingRoutes } from './bookings/routes';
import { NightCaps } from './bookings/night-cap';
import { nightCapRoutes } from './bookings/night-cap-routes';
import { Bookings, checkBookingRequestTtl, DEFAULT_BOOKING_REQUEST_TTL_SECONDS } from './bookings/bookings';
import { openDatabase } from './database';
import { Conversations } from './conversations/conversations';
import { conversationRoutes } from './conversations/routes';
import { Favourites } from './favourites/favourites';
import { favouriteRoutes } from './favourites/routes';
import { checkHoldTtl, DEFAULT_HOLD_TTL_SECONDS, Holds } from './holds/holds';
import { holdRoutes } from './holds/routes';
import { HostDashboard } from './hosts/dashboard';
import { HostEarnings } from './hosts/earnings';
import { HostStatement } from './hosts/statement';
import { HostTouristTax } from './hosts/tourist-tax';
import { hostRoutes } from './hosts/routes';
import { HostTraders } from './hosts/trader';
import { Listings } from './listings/listings';
import { ListingReports } from './listings/listing-reports';
import { Verification } from './listings/verification';
import { verificationRoutes } from './listings/verification-routes';
import { listingRoutes } from './listings/routes';
import { CityRegistrations } from './listings/registration';
import { cityRegistrationRoutes } from './listings/city-registration-routes';
import { organisationRoutes } from './organisations/routes';
import { Organisations } from './organisations/organisations';
import {
  checkMessageNoticeWindow,
  checkNotifyUrl,
  DEFAULT_MESSAGE_NOTICE_WINDOW_SECONDS,
  Notices,
} from './notices/notices';
import { NoticePreferenceStore } from './notices/preferences';
import { noticePreferenceRoutes } from './notices/preference-routes';
import { checkQuoteTtl, DEFAULT_QUOTE_TTL_SECONDS, Quotes } from './quotes/quotes';
import { quoteRoutes } from './quotes/routes';
import { PromotionCodes } from './quotes/promotion-codes';
import { promotionCodeRoutes } from './quotes/promotion-code-routes';
import { checkPaymentProviderUrl, PaymentProvider } from './payments/provider';
import { PayoutAccounts } from './payments/payout-accounts';
import { BookingPayments, checkPaymentTtl, DEFAULT_PAYMENT_TTL_SECONDS } from './payments/booking-payments';
import { paymentWebhookRoutes, payoutAccountRoutes } from './payments/routes';
import { HostBankDetails } from './payments/bank-details';
import { Refunds } from './payments/refunds';
import { refundRoutes } from './payments/refund-routes';
import { Payouts } from './payments/payouts';
import { Disputes } from './payments/disputes';
import { payoutRoutes } from './payments/payout-routes';
import { PayoutPause } from './payments/payout-pause';
import { payoutPauseRoutes } from './payments/payout-pause-routes';
import { PayoutSchedules } from './payments/payout-schedule';
import { WebhookEvents } from './payments/webhook-events';
import { checkTransferConfirmDays, DEFAULT_TRANSFER_CONFIRM_DAYS, Transfers } from './payments/transfers';
import { lapseUnpaid } from './bookings/expiry';
import { inTransaction } from './transactions';
import { checkJobsInterval, DEFAULT_JOBS_INTERVAL_SECONDS, Jobs } from './jobs';
import { Administrators, checkAdminEmails } from './accounts/administrators';
import { Reconciler } from './reconciliation/reconciliation';
import { reconciliationRoutes } from './reconciliation/routes';
import { ModerationQueue } from './moderation/moderation';
import { moderationRoutes } from './moderation/routes';
import { AuditLog } from './audit/audit';
import { auditRoutes } from './audit/routes';
import { AccountFlags } from './flags/flags';
import { flagRoutes } from './flags/routes';
import { Upholding } from './moderation/upholding';
import { receiptRoutes } from './receipts/routes';
import { TravellerExport } from './export/traveller-export';
import { exportRoutes } from './export/routes';
import { Reviews } from './reviews/reviews';
import { reviewRoutes } from './reviews/routes';
import { GuestReviews } from './reviews/guest-reviews';
import { Ratings } from './reviews/ratings';
import { ReviewReplies } from './reviews/replies';
import { ReviewReports } from './reviews/reports';
import { checkClockOffset, clockNow, DEFAULT_CLOCK_OFFSET_DAYS, setClockOffsetDays } from './clock';
import { Claims } from './claims/claims';
import { claimRoutes } from './claims/routes';
import { Support } from './support/support';
import { supportRoutes } from './support/routes';
import { Donations } from './donations/donations';
import { donationRoutes } from './donations/routes';
import { Transparency } from './transparency/transparency';
import { transparencyRoutes } from './transparency/routes';
import { PaymentCosts } from './payment-costs/payment-costs';
import { paymentCostRoutes } from './payment-costs/routes';
import { Rates } from './rates/rates';
import { CardFees } from './quotes/card-fees';
import { cardFeeRoutes } from './quotes/card-fee-routes';
import { rateRoutes } from './rates/routes';
import { CityTouristTaxes } from './quotes/city-tourist-tax';
import { cityTouristTaxRoutes } from './quotes/city-tourist-tax-routes';
import { HostsReport } from './hosts-report/hosts-report';
import { hostsReportRoutes } from './hosts-report/routes';
import { OperationsDashboard } from './operations/dashboard';
import { operationsRoutes } from './operations/routes';
import { CalendarLinks } from './calendar-export/calendar-links';
import { CalendarExport } from './calendar-export/calendar-export';
import { calendarRoutes } from './calendar-export/routes';
import { CalendarConflicts } from './calendar-import/conflicts';
import { DEFAULT_IMPORT_TIMEOUT_MS, ImportedCalendars } from './calendar-import/imported-calendars';
import { calendarImportRoutes } from './calendar-import/routes';
import { Terms } from './terms/terms';
import { termsRoutes } from './terms/routes';

/** The running application: what the server entry point and the tests start and stop. */
export interface Application {
  readonly server: FastifyInstance;
  readonly apiPrefix: string;
  /** `http://host:port` once started. */
  readonly address: string;
  start(port?: number): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Builds the application. Every route is served under `/<apiPrefix>` (`/v1` by default). What the
 * application keeps is stored in the PostgreSQL database at `databaseUrl` (`DATABASE_URL` by default, required). A quote
 * stays valid for `quoteTtlSeconds` (`QUOTE_TTL_SECONDS` by default, 1800). A booking request waits for its host for
 * `bookingRequestTtlSeconds` (`BOOKING_REQUEST_TTL_SECONDS` by default, 86400) before it expires. When `notifyUrl` is
 * given (`NOTIFY_URL` by default), every new booking sends its host a notice to that address until it is accepted, and every
 * new message sends the other side of its conversation a notice, at most once per conversation per `messageNoticeWindowSeconds`
 * (`MESSAGE_NOTICE_WINDOW_SECONDS` by default, 900). An account may turn off its notices of a booking or of a message; a notice of
 * a kind turned off is not made at all. A professional host gives its trader information (request 78), which every one of its listings
 * shows as it stands; a host that never gave it, or cleared it, is private and its listings show `trader: null`. An administrator sets
 * the registration number a city requires of its listings and the pattern it must match (request 79); a listing published in such a
 * city shows a number the pattern accepts, and a listing already published is not checked again. An account asks for a six-digit email verification code, which is sent to its address
 * as a notice; the code is valid for `emailCodeTtlSeconds` (`EMAIL_CODE_TTL_SECONDS` by default, 900). Without a `notifyUrl`
 * nothing is sent. An account may turn on two-factor sign-in (request 77): its sign-in then also needs a six-digit code of its
 * authenticator app, or one of its ten recovery codes, each usable once. Codes follow the machine's clock, not the OpenStay clock. A hold keeps its nights for `holdTtlSeconds` (`HOLD_TTL_SECONDS` by
 * default, 900) unless it is released or used first.
 * The payment provider is at `paymentProviderUrl` (`PAYMENT_PROVIDER_URL`), called with `paymentProviderKey` (`PAYMENT_PROVIDER_KEY`,
 * required with the URL). Its webhooks are checked with `paymentWebhookSecret` (`PAYMENT_WEBHOOK_SECRET`). Without a URL the
 * application starts, and what needs the provider is refused. A confirmed booking is due its payment `paymentTtlSeconds`
 * after its confirmation (`PAYMENT_TTL_SECONDS` by default, 3600); one still unpaid then lapses at the next sweep, and a
 * payment that succeeds for it once it has lapsed is refunded in full. A paid booking that is cancelled is refunded what its cancellation left refundable. A claim
 * an administrator decides for its traveller is refunded what the decision says is owed, or what is left of what was paid if less.
 * A host is paid what its paid bookings earned, once their check-in has begun, through its enabled payout account: each booking
 * on its own by default, or, on a weekly schedule, the bookings due together once a week on the host's weekday (in UTC).
 * A traveller's proof of a direct transfer waits `transferConfirmDays` (`TRANSFER_CONFIRM_DAYS` by default, 7) for its host before it
 * reads unconfirmed.
 * The work nobody asks for (lapses, the refunds, and the payouts) runs when the application starts and then every
 * `jobsIntervalSeconds` (`JOBS_INTERVAL_SECONDS` by default, 60), and at once after a provider webhook or a cancellation.
 * The accounts whose email is in `adminEmails` (`ADMIN_EMAILS` by default: a comma-separated list) are administrators, who alone
 * reconcile a day of the provider's transactions with OpenStay's own movements of it.
 * OpenStay's time is the machine's time moved by `clockOffsetDays` whole days (`CLOCK_OFFSET_DAYS` by default, 0): every date and
 * deadline reads it. The age of a provider's webhook signature keeps the machine's time.
 * A donation (request 80) is a payment the provider is asked for with `donation:<id>` as its reference, given to the donor at the
 * `payUrl` the provider gave. It is never a booking's money: no host is paid it, no statement lists it, and no receipt is made for it.
 * Reconciliation counts its charge and fee.
 * The transparency indicators (request 82) of a month are read by anyone: its bookings, the provider's fees, the donations, and the
 * running costs an administrator entered, with the cost per booking. Only an administrator enters running costs, each entry in the audit log.
 * The payment costs of a month (request 83) are read by administrators only: the provider's payments and what they took, the fees
 * borne by hosts and by OpenStay, and the bookings paid directly, with no fee.
 * The rates (request 88) are how much of GBP, CHF and JPY one euro buys: read by anyone, and set only by an administrator, each setting in the
 * audit log. A search or a quote read with `display` gains each amount's indicative value in that currency, at the rates of the moment it is read.
 * The card fee (request 90) is the provider's fee for paying a booking. In the countries an administrator lists (`PUT /admin/fee-pass-through`,
 * each setting in the audit log, none until set), the traveller pays it: a quote for such a listing has a `cardFee` line, which the provider's
 * schedule prices on the whole payment, and which no refund takes back. Elsewhere the host bears the fee, as before.
 * A city's tourist tax (request 91) is set by an administrator (`PUT /admin/cities/{city}/tourist-tax`, each setting in the audit log), and
 * the quotes of every listing in that city price its tax by the rule, in place of the host's own figure. A quote or a booking may give its
 * `children`, whom the city may exempt; they are guests for everything else.
 * The yearly report on hosts (request 94) is read by administrators only: for a year, each host's bookings whose payment succeeded and
 * were not refunded in full, by country and currency, with their nights, what was paid less refunds, and the fees, and whether the host
 * is reportable (30 bookings, or 2,000 euros paid, across its rows).
 * Each listing has a secret calendar address (request 95), made with the listing and read by its host and the managers of its organisation
 * (`GET /listings/{id}/calendar-link`, replaced by `POST .../rotate`). Whoever knows the secret reads the listing's calendar without signing
 * in, as an iCalendar file of the nights it gives away (its confirmed or waiting bookings, and its blocked nights), with the dates only.
 * The file is read from what is stored at the time of the read: a replaced secret answers 404 at once.
 * A listing imports up to 10 outside calendars (request 96, `PUT`/`GET /listings/{id}/imported-calendars`). Each sweep fetches every
 * address, with `importTimeoutMs` (10,000) to answer; the events of a successful fetch replace those of the one before, and block their
 * nights from today on, except those a booking or a hold has. A calendar night they block shows `source: "import"`; the export leaves them out.
 * An event that shares a night with a confirmed booking is a conflict (request 97, `GET /listings/{id}/calendar-conflicts`): the sweep
 * records it once, and the host is sent a `calendar-conflict` notice (with `NOTIFY_URL`). The shared nights stay the booking's; a
 * booking that leaves frees its nights at once, and the event blocks them again at the next sweep.
 * The terms (request 98) are published by an administrator, one version each, never changed; the one published last is the current one,
 * and none exists until one is published. Anyone reads the current version or one by its name. An account accepts the current version,
 * and needs to have accepted it to book (as its traveller) or to publish a listing (as its host or a manager of its organisation): until
 * then it is refused (403). A booking keeps the version its traveller had accepted, as `termsVersion`, `null` when none existed then.
 * An administrator pauses every payout (request 100, `POST /admin/payouts/pause` with a `reason` of 1 to 500 characters) and resumes them
 * (`POST /admin/payouts/resume`); `GET /admin/payouts/status` reads whether they are paused, since when and why. While paused no server
 * sends a payout to the provider, and what is owed waits for the resume; payments, refunds and webhooks go on. Each pause and resume is an
 * entry of the audit log, and a pause is refused (409) while paused, a resume while not paused.
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databaseUrl = process.env.DATABASE_URL,
  quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS || DEFAULT_QUOTE_TTL_SECONDS),
  bookingRequestTtlSeconds = Number(process.env.BOOKING_REQUEST_TTL_SECONDS || DEFAULT_BOOKING_REQUEST_TTL_SECONDS),
  holdTtlSeconds = Number(process.env.HOLD_TTL_SECONDS || DEFAULT_HOLD_TTL_SECONDS),
  notifyUrl = process.env.NOTIFY_URL || undefined,
  messageNoticeWindowSeconds = Number(
    process.env.MESSAGE_NOTICE_WINDOW_SECONDS || DEFAULT_MESSAGE_NOTICE_WINDOW_SECONDS,
  ),
  emailCodeTtlSeconds = Number(process.env.EMAIL_CODE_TTL_SECONDS || DEFAULT_EMAIL_CODE_TTL_SECONDS),
  paymentProviderUrl = process.env.PAYMENT_PROVIDER_URL || undefined,
  paymentProviderKey = process.env.PAYMENT_PROVIDER_KEY || undefined,
  paymentWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || undefined,
  paymentTtlSeconds = Number(process.env.PAYMENT_TTL_SECONDS || DEFAULT_PAYMENT_TTL_SECONDS),
  jobsIntervalSeconds = Number(process.env.JOBS_INTERVAL_SECONDS || DEFAULT_JOBS_INTERVAL_SECONDS),
  adminEmails = process.env.ADMIN_EMAILS || '',
  clockOffsetDays = Number(process.env.CLOCK_OFFSET_DAYS || DEFAULT_CLOCK_OFFSET_DAYS),
  transferConfirmDays = Number(process.env.TRANSFER_CONFIRM_DAYS || DEFAULT_TRANSFER_CONFIRM_DAYS),
  importTimeoutMs = DEFAULT_IMPORT_TIMEOUT_MS,
}: {
  apiPrefix?: string;
  port?: number;
  databaseUrl?: string;
  quoteTtlSeconds?: number;
  bookingRequestTtlSeconds?: number;
  holdTtlSeconds?: number;
  notifyUrl?: string;
  messageNoticeWindowSeconds?: number;
  emailCodeTtlSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  adminEmails?: string;
  clockOffsetDays?: number;
  transferConfirmDays?: number;
  importTimeoutMs?: number;
} = {}): Promise<Application> {
  // Body fields keep their JSON types: a number sent where a string is due is refused, not converted.
  if (databaseUrl === undefined) {
    throw new Error('DATABASE_URL is needed: the PostgreSQL database OpenStay keeps its state in');
  }
  const server = Fastify({ ajv: { customOptions: { coerceTypes: false } } });
  checkQuoteTtl(quoteTtlSeconds);
  checkBookingRequestTtl(bookingRequestTtlSeconds);
  checkHoldTtl(holdTtlSeconds);
  checkPaymentTtl(paymentTtlSeconds);
  checkJobsInterval(jobsIntervalSeconds);
  checkClockOffset(clockOffsetDays);
  checkTransferConfirmDays(transferConfirmDays);
  const administrators = new Administrators(checkAdminEmails(adminEmails));
  if (notifyUrl !== undefined) {
    checkNotifyUrl(notifyUrl);
  }
  checkMessageNoticeWindow(messageNoticeWindowSeconds);
  checkEmailCodeTtl(emailCodeTtlSeconds);
  if (paymentProviderUrl !== undefined) {
    checkPaymentProviderUrl(paymentProviderUrl);
    if (paymentProviderKey === undefined) {
      throw new Error('PAYMENT_PROVIDER_KEY is needed with PAYMENT_PROVIDER_URL');
    }
  }
  setClockOffsetDays(clockOffsetDays);
  const database = await openDatabase(databaseUrl);

  const accounts = new Accounts(database);
  const closings = new AccountClosings(database);
  const terms = new Terms(database);
  const listings = new Listings(database, terms);
  const calendarLinks = new CalendarLinks(database, listings);
  const calendarExport = new CalendarExport(database);
  const listingReports = new ListingReports(database, listings);
  const provider =
    paymentProviderUrl === undefined || paymentProviderKey === undefined
      ? undefined
      : new PaymentProvider(paymentProviderUrl, paymentProviderKey);
  const cardFees = new CardFees(database, provider);
  const cityTaxes = new CityTouristTaxes(database);
  const quotes = new Quotes(database, listings, quoteTtlSeconds, cardFees, cityTaxes);
  const notices = new Notices(database, notifyUrl, messageNoticeWindowSeconds);
  const calendarConflicts = new CalendarConflicts(database, listings, notices);
  const importedCalendars = new ImportedCalendars(database, listings, calendarConflicts, importTimeoutMs);
  const noticePreferences = new NoticePreferenceStore(database);
  const verifications = new EmailVerifications(database, notices, emailCodeTtlSeconds);
  const twoFactor = new TwoFactor(database);
  const suspensions = new AccountSuspensions(database, notices);
  const bookings = new Bookings(
    database,
    listings,
    quotes,
    notices,
    bookingRequestTtlSeconds,
    paymentTtlSeconds,
    cardFees,
    cityTaxes,
    terms,
  );
  const promotionCodes = new PromotionCodes(database, listings);
  const favourites = new Favourites(database, listings);
  const conversations = new Conversations(database, listings, notices);
  const holds = new Holds(database, listings, holdTtlSeconds);
  const dashboard = new HostDashboard(database, bookings);
  const statement = new HostStatement(database);
  const touristTax = new HostTouristTax(database);
  const earnings = new HostEarnings(database);
  const organisations = new Organisations(database, listings);
  const payoutAccounts = new PayoutAccounts(database);
  const bankDetails = new HostBankDetails(database);
  const traders = new HostTraders(database);
  const cityRegistrations = new CityRegistrations(database);
  const webhookEvents = new WebhookEvents(database);
  const bookingPayments = new BookingPayments(database, bookings, provider, transferConfirmDays);
  const donations = new Donations(database, bookings, provider);
  const transparency = new Transparency(database);
  const paymentCosts = new PaymentCosts(database);
  const rates = new Rates(database);
  const hostsReport = new HostsReport(database, rates);
  const payoutPauses = new PayoutPause(database);
  const operationsDashboard = new OperationsDashboard(database, payoutPauses);
  const transfers = new Transfers(database, bookings, bookingPayments);
  const refunds = new Refunds(database, provider);
  const payouts = new Payouts(database, provider, payoutPauses);
  const payoutSchedules = new PayoutSchedules(database);
  const disputes = new Disputes(database);
  const reconciler = new Reconciler(database, provider);
  const travellerExport = new TravellerExport(database, bookings, bookingPayments, quotes, holds, favourites);
  const reviews = new Reviews(database, bookings, listings);
  const guestReviews = new GuestReviews(database, bookings);
  const ratings = new Ratings(database);
  const replies = new ReviewReplies(database, bookings);
  const reviewReports = new ReviewReports(database);
  const moderation = new ModerationQueue(database);
  const upholding = new Upholding(database, moderation, listings);
  const audit = new AuditLog(database);
  const flags = new AccountFlags(database);
  const verification = new Verification(database, listings);
  const claims = new Claims(database, bookings, refunds);
  const support = new Support(database);
  // The background work: lapses, then the refunds, then the payouts they leave due, then the imported calendars. A run that fails is logged, and the next run still happens.
  const jobs = new Jobs(
    async () => {
      await inTransaction(database, () => lapseUnpaid(database, clockNow()));
      await refunds.send();
      await payouts.send();
      await importedCalendars.sweep();
    },
    jobsIntervalSeconds,
    error => server.log.error(error),
  );
  // Senders and the background work finish before the database closes, so nothing is written to a closed database.
  server.addHook('onClose', async () => {
    await jobs.stop();
    await notices.stop();
    await database.close();
  });
  await server.register(cors);
  await server.register(
    async routes => {
      await routes.register(accountRoutes, { accounts, closings, terms });
      await routes.register(termsRoutes, { accounts, administrators, terms });
      await routes.register(emailRoutes, { accounts, verifications, notices });
      await routes.register(twoFactorRoutes, { accounts, twoFactor });
      await routes.register(suspensionRoutes, {
        accounts,
        administrators,
        suspensions,
        afterChange: () => jobs.nudge(),
      });
      await routes.register(listingRoutes, {
        accounts,
        listings,
        ratings,
        reports: listingReports,
        traders,
        rates,
        cityTaxes,
      });
      await routes.register(rateRoutes, { accounts, administrators, rates });
      await routes.register(cardFeeRoutes, { accounts, administrators, cardFees });
      await routes.register(cityTouristTaxRoutes, { accounts, administrators, cityTaxes });
      await routes.register(nightCapRoutes, { accounts, administrators, listings, caps: new NightCaps(database) });
      await routes.register(cityRegistrationRoutes, { accounts, administrators, registrations: cityRegistrations });
      await routes.register(quoteRoutes, { accounts, quotes, rates });
      await routes.register(promotionCodeRoutes, { accounts, promotionCodes });
      await routes.register(bookingRoutes, {
        accounts,
        listings,
        bookings,
        payments: bookingPayments,
        transfers,
        bankDetails,
        afterChange: () => jobs.nudge(),
      });
      await routes.register(favouriteRoutes, { accounts, favourites });
      await routes.register(conversationRoutes, { accounts, conversations });
      await routes.register(holdRoutes, { accounts, holds });
      await routes.register(hostRoutes, {
        accounts,
        listings,
        dashboard,
        statement,
        touristTax,
        earnings,
        bankDetails,
        traders,
      });
      await routes.register(organisationRoutes, { accounts, organisations });
      await routes.register(payoutAccountRoutes, { accounts, payoutAccounts, provider });
      await routes.register(payoutRoutes, { accounts, payouts, schedules: payoutSchedules });
      await routes.register(payoutPauseRoutes, {
        accounts,
        administrators,
        pauses: payoutPauses,
        afterChange: () => jobs.nudge(),
      });
      await routes.register(refundRoutes, {
        accounts,
        bookings,
        refunds,
        afterChange: () => jobs.nudge(),
      });
      await routes.register(reconciliationRoutes, { accounts, administrators, reconciler });
      await routes.register(moderationRoutes, {
        accounts,
        administrators,
        queue: moderation,
        upholding,
        listings,
      });
      await routes.register(verificationRoutes, { accounts, administrators, verification });
      await routes.register(auditRoutes, { accounts, administrators, audit });
      await routes.register(flagRoutes, { accounts, administrators, flags });
      await routes.register(claimRoutes, {
        accounts,
        administrators,
        claims,
        afterChange: () => jobs.nudge(),
      });
      await routes.register(supportRoutes, { accounts, administrators, support });
      await routes.register(noticePreferenceRoutes, { accounts, preferences: noticePreferences });
      await routes.register(receiptRoutes, { accounts, database });
      await routes.register(exportRoutes, { accounts, travellerExport });
      await routes.register(reviewRoutes, {
        accounts,
        reviews,
        guestReviews,
        ratings,
        replies,
        reports: reviewReports,
      });
      await routes.register(donationRoutes, { accounts, donations });
      await routes.register(transparencyRoutes, { accounts, administrators, transparency });
      await routes.register(paymentCostRoutes, { accounts, administrators, paymentCosts });
      await routes.register(hostsReportRoutes, { accounts, administrators, report: hostsReport });
      await routes.register(operationsRoutes, { accounts, administrators, dashboard: operationsDashboard });
      await routes.register(calendarRoutes, { accounts, links: calendarLinks, exporter: calendarExport, apiPrefix });
      await routes.register(calendarImportRoutes, {
        accounts,
        imported: importedCalendars,
        conflicts: calendarConflicts,
      });
      await routes.register(paymentWebhookRoutes, {
        payoutAccounts,
        bookingPayments,
        donations,
        refunds,
        payouts,
        disputes,
        webhookEvents,
        webhookSecret: paymentWebhookSecret,
        afterChange: () => jobs.nudge(),
      });
    },
    { prefix: `/${apiPrefix}` },
  );

  let address = '';
  return {
    server,
    apiPrefix,
    get address() {
      return address;
    },
    async start(listenOn = port) {
      address = await server.listen({ port: listenOn, host: '127.0.0.1' });
      // Notices a previous run recorded and never saw accepted are sent again now.
      await notices.resume();
      await jobs.start();
    },
    async stop() {
      await server.close();
    },
  };
}
