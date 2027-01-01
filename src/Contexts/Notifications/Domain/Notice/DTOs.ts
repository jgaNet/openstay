/**
 * Every notice's body carries `lang`: the language of the account it is for, as it was when the notice arose (feature 86). It is
 * asked for when the notice is owed, from the account's own language, and kept with the notice, so a notice not accepted yet is
 * sent again in the language it was owed in (docs/adr/0085-the-language-of-an-account-is-accounts-fact-and-each-notice-keeps-the-language-it-was-owed-in.md).
 */

/**
 * A notice about a stay, told to its host: a stay booked at once, or a request waiting for them. A stay booked at once that owes a
 * payment is booked, not confirmed: it carries `awaitingPayment`, its dates, the moment it is due by (`dueBy`, read in the listing's
 * `timeZone` when it is known) and `payWithinMinutes`, how long its traveller had left to pay when it was owed; it lapses if it is
 * not paid (the payment-deadline storm, ADR 165). A notice owed before ADR 165 carries `payWithinMinutes` alone, and is read as
 * awaiting its payment too. A free stay carries none of them: it is confirmed.
 */
export interface BookingNoticeBody {
  kind: 'booking-confirmed' | 'booking-requested';
  hostId: string;
  bookingId: string;
  payWithinMinutes?: number | null;
  awaitingPayment?: boolean;
  checkIn?: string;
  checkOut?: string;
  dueBy?: string;
  timeZone?: string | null;
  lang: string;
}

/** Whether a notice of a stay booked at once tells a stay that is not paid yet (ADR 165). */
export const awaitsPayment = (
  body: Pick<BookingNoticeBody, 'kind' | 'awaitingPayment' | 'payWithinMinutes'>,
): boolean =>
  body.kind === 'booking-confirmed' && (body.awaitingPayment === true || typeof body.payWithinMinutes === 'number');

/**
 * A stay confirmed at its host's listing was not paid by its deadline and lapsed: the host is told that its nights are free again
 * (the payment-deadline storm). Owed once per booking; it cannot be turned off, as the notice of the booking it undoes could not be
 * relied on without it.
 */
export interface BookingLapsedNoticeBody {
  kind: 'booking-lapsed';
  hostId: string;
  bookingId: string;
  lang: string;
}

/**
 * The traveller of a booking not paid yet is reminded that it lapses unless paid within `payWithinMinutes` (the payment-deadline
 * storm). Owed once per booking; it cannot be turned off.
 */
export interface PaymentReminderNoticeBody {
  kind: 'payment-reminder';
  accountId: string;
  bookingId: string;
  payWithinMinutes: number;
  lang: string;
}

/**
 * A stay cancelled by its host or by the platform, told to its traveller: the account is the traveller's, the booking is the stay.
 * `by` is who cancelled, and `checkIn` and `checkOut` the stay's days, YYYY-MM-DD (the cancellation-notices storm); a notice owed
 * before them has none of the three, and was a cancellation by the platform. It cannot be turned off.
 */
export interface BookingCancelledNoticeBody {
  kind: 'booking-cancelled';
  accountId: string;
  bookingId: string;
  by?: 'host' | 'platform';
  checkIn?: string;
  checkOut?: string;
  lang: string;
}

/**
 * A stay cancelled by its traveller or by the platform, told to the host of its listing, who was told it was booked: its nights are
 * free again (the cancellation-notices storm). `checkIn` and `checkOut` are the stay's days, YYYY-MM-DD, when the fact said them.
 * Owed once per booking; it cannot be turned off, as the notice of the booking it undoes could not be relied on without it.
 */
export interface HostBookingCancelledNoticeBody {
  kind: 'host-booking-cancelled';
  hostId: string;
  bookingId: string;
  by: 'traveller' | 'platform';
  checkIn?: string;
  checkOut?: string;
  lang: string;
}

/**
 * A request its traveller took back before its host answered, told to the host of its listing (the withdraw-a-request storm): its
 * nights are free again and nothing is to be done. `checkIn` and `checkOut` are the stay's days, YYYY-MM-DD. Owed once per booking;
 * the host may turn it off. It is not pushed, and the traveller who withdrew it is not told.
 */
export interface BookingWithdrawnNoticeBody {
  kind: 'booking-withdrawn';
  hostId: string;
  bookingId: string;
  checkIn: string;
  checkOut: string;
  lang: string;
}

/**
 * What became of a request, told to its traveller (ADR 120): accepted (the stay is theirs once they pay it, before it lapses),
 * declined by its host, or expired undecided. The account is the traveller's, the booking is the request. Owed once per booking
 * and kind; it cannot be turned off: an accepted request lapses unpaid, and a traveller left waiting does not book elsewhere.
 */
export interface RequestOutcomeNoticeBody {
  kind: 'booking-accepted' | 'booking-declined' | 'booking-expired';
  accountId: string;
  bookingId: string;
  lang: string;
}

/**
 * A notice about a message: `message`, told to one of the two parties of a conversation (the other side of the message), or to an
 * account the Akoste team wrote to; `team-message`, told to each administrator when an account writes to the team (ADR 153), the
 * conversation being that account's with the team.
 */
export interface MessageNoticeBody {
  kind: 'message' | 'team-message';
  accountId: string;
  conversationId: string;
  lang: string;
}

/**
 * A calendar event that shares nights with a confirmed booking of the listing, told to the listing's host (feature 97). `id` is the
 * conflict's identity, which Booking kept for its calendar, its event and its booking: a conflict is owed one notice ever. `url` is the
 * calendar's address, `uid` the event's, `from` its first night and `to` the day after its last, YYYY-MM-DD. It cannot be turned off.
 */
export interface CalendarConflictNoticeBody {
  kind: 'calendar-conflict';
  hostId: string;
  bookingId: string;
  listingId: string;
  url: string;
  uid: string;
  from: string;
  to: string;
  lang: string;
}

/**
 * The health of an outside calendar a listing follows, told to the listing's host (the calendar-sync-health storm): it has gone six hours
 * without a successful read (`outside-calendar-stopped`), or it was read again after that (`outside-calendar-answering`). `id` is the
 * fact's, which Booking announced: each owes one notice ever. `url` is the calendar's address, `reason` why its fetches failed
 * (`unreachable` or `notACalendar`), `lastAnsweredAt` when it last answered, an ISO instant, null when it never did. It cannot be turned off,
 * like a calendar conflict: a calendar no longer followed lets a night be booked twice.
 */
export interface OutsideCalendarNoticeBody {
  kind: 'outside-calendar-stopped' | 'outside-calendar-answering';
  hostId: string;
  listingId: string;
  url: string;
  reason: 'unreachable' | 'notACalendar';
  lastAnsweredAt: string | null;
  lang: string;
}

/**
 * A code to verify an account's email, told to that account at its current address. It is a security notice: it is sent
 * whatever the account's preferences say (request 75 does not reach it). Its id is the verification request's id, which
 * Accounts announced (docs/adr/0078-an-email-is-verified-with-a-code-the-account-keeps-and-counts-its-wrong-tries.md).
 */
export interface EmailVerificationNoticeBody {
  kind: 'email-verification';
  accountId: string;
  email: string;
  code: string;
  lang: string;
}

/**
 * A stay paid by card, told to its host as received: the payout follows the arrival (ADR 118). It only informs; the host accepts
 * nothing. `checkIn` and `checkOut` are the stay's days, YYYY-MM-DD. Owed once per booking; it cannot be turned off.
 */
export interface StayPaidNoticeBody {
  kind: 'stay-paid';
  hostId: string;
  bookingId: string;
  checkIn: string;
  checkOut: string;
  /**
   * The latest moment the payout is released if the traveller reports nothing at the arrival, an ISO instant told in `timeZone`
   * (ADR 121); null when it was not known, and absent from a notice owed before it was told.
   */
  releasedBy?: string | null;
  timeZone?: string | null;
  lang: string;
}

/**
 * A stay paid by card, told to its traveller as confirmed (ADR 121): what they paid (`amount`, in the minor unit of `currency`), when
 * (`paidAt`, an ISO instant told in the listing's `timeZone`, or in UTC when it was not known), and the stay's days. Owed once per
 * booking; it cannot be turned off: it is the proof of a payment.
 */
export interface StayPaymentConfirmedNoticeBody {
  kind: 'payment-confirmed';
  accountId: string;
  bookingId: string;
  amount: number;
  currency: string;
  paidAt: string;
  checkIn: string;
  checkOut: string;
  timeZone: string | null;
  lang: string;
}

/**
 * The arrival instructions of a paid stay, told to its traveller the day before the check-in (ADR 118): the host side's instructions
 * as they stood then, or null when it wrote none (the email then invites the traveller to write to the host). `arrivesAt` is when
 * they may arrive, an ISO instant told in the listing's time zone `timeZone`. Owed once per booking; it cannot be turned off.
 */
export interface ArrivalInstructionsNoticeBody {
  kind: 'arrival-instructions';
  accountId: string;
  bookingId: string;
  arrivesAt: string;
  timeZone: string;
  instructions: string | null;
  lang: string;
}

/**
 * An administrator of Akoste acting on an account, told to that account each time one starts (ADR 125): from `startedAt` until
 * `endsAt`, ISO instants an hour apart, for `reason`, as the administrator gave it. The administrator is not named: Akoste acts.
 * Its id is the acting session's, which Accounts announced: a session owes one notice ever. It cannot be turned off: with the audit
 * log, it is the account's protection.
 */
export interface AdministratorActingNoticeBody {
  kind: 'administrator-acting';
  accountId: string;
  startedAt: string;
  endsAt: string;
  reason: string;
  lang: string;
}

/**
 * What an administrator decided on a setting a host proposed for a listing (ADR 124), told to that host: accepted (the setting joined
 * the list as `setting`, labelled `labels`), merged into `setting` of the list, or refused with `reason`. Its id is the decision's for
 * that listing, so a redelivered decision owes nothing new. It cannot be turned off: it answers what the host asked.
 */
export interface SettingProposalNoticeBody {
  kind: 'setting-proposal-decided';
  hostId: string;
  listingId: string;
  title: string;
  wording: string;
  outcome: 'accepted' | 'merged' | 'refused';
  setting: string | null;
  labels: { fr: string; en: string } | null;
  reason: string | null;
  lang: string;
}

/**
 * The link that sets a new password, told to the account it is for (ADR 128): the account's id and the `token` the link carries,
 * until `expiresAt`, an ISO instant. Its id is the reset request's, which Accounts announced: a request owes one notice ever. It is
 * a security notice, sent whatever the account's preferences say.
 */
export interface PasswordResetNoticeBody {
  kind: 'password-reset';
  accountId: string;
  token: string;
  expiresAt: string;
  lang: string;
}

/**
 * An account invited to a trip by a member (ADR 237): who invited (`invitedByName`, as the trip shows them), the trip's name and
 * the link that joins it, and, for an account that has no password of its own, the temporary one it signs in with once
 * (`temporaryPassword`) and when that stops working (`expiresAt`, an ISO instant), both null otherwise. Its id is the
 * invitation's. It is sent whatever the account's preferences say: it is the only way the person learns of it.
 */
export interface TripInvitationNoticeBody {
  kind: 'trip-invitation';
  accountId: string;
  invitedByName: string;
  tripName: string;
  invitationUrl: string;
  temporaryPassword: string | null;
  expiresAt: string | null;
  lang: string;
}

/**
 * The account's password changed through a reset link, at `at`, an ISO instant, and every session before was signed out (ADR 128).
 * Its id is the change's, which Accounts announced. It cannot be turned off: it is how an account sees a change it did not make.
 */
export interface PasswordChangedNoticeBody {
  kind: 'password-changed';
  accountId: string;
  at: string;
  lang: string;
}

/**
 * The account's email changed, at `at`, an ISO instant, from `previousEmail` to `email`, and every session before was signed out
 * (ADR 155). Told to the address it left, which is where its owner still reads if the change was not theirs; its id is the change's,
 * which Accounts announced. It cannot be turned off.
 */
export interface EmailChangedNoticeBody {
  kind: 'email-changed';
  accountId: string;
  previousEmail: string;
  email: string;
  at: string;
  lang: string;
}

/**
 * A monthly donation that lapsed, told to its donor (ADR 139): the provider could not take a month of `amount` (cents of euro) and gave
 * up, so no month is taken any more. Its id is the monthly donation's, which Sustainability announced: a pledge owes one notice ever.
 * It cannot be turned off: the donor did not ask for it to end.
 */
export interface MonthlyDonationInterruptedNoticeBody {
  kind: 'monthly-donation-interrupted';
  accountId: string;
  amount: number;
  lang: string;
}

/**
 * The notice that a traveller asked for the invoice of a stay and it waits for the host's invoicing details (ADR 149): told to the host,
 * once per invoice. It cannot be turned off: the invoice is owed to the traveller.
 */
export interface InvoiceAwaitingHostNoticeBody {
  kind: 'invoice-awaiting-host';
  hostId: string;
  bookingId: string;
  lang: string;
}

/**
 * The notice that the invoice of a stay was issued, under its `number` in the host's sequence (ADR 149): told to the traveller who asked
 * for it, once per invoice.
 */
export interface InvoiceIssuedNoticeBody {
  kind: 'invoice-issued';
  accountId: string;
  bookingId: string;
  number: string;
  lang: string;
}

/**
 * The notice that a booking's telling to the channel manager was given up (ADR 183): told again later and later, it still failed three
 * days after its first failure, and the owner and each manager of the establishment's organisation (`accountId`) is told, once, to tell
 * the channel manager by hand. `subject` is what was not told: the reservation, a change of dates, a cancellation.
 */
export interface TellingGivenUpNoticeBody {
  kind: 'telling-given-up';
  accountId: string;
  establishmentId: string;
  bookingId: string;
  subject: 'reservation' | 'change' | 'cancellation';
  lang: string;
}

/**
 * The notice that a feature reserved to the account, or to an organisation it owns or manages, opens to everyone on `until`, an ISO
 * instant, thirty days from now or less (the feature-reservations storm): told once per reservation, end date and account, to extend it
 * if it wishes. `feature` is the feature's public name and `description` what it is. It cannot be turned off: the client paid for the
 * reservation.
 */
export interface FeatureReservationEndingNoticeBody {
  kind: 'feature-reservation-ending';
  accountId: string;
  feature: string;
  description: string;
  until: string;
  lang: string;
}

/**
 * The notice that the provider could not hold an event venue's deposit (the event-venues storm): told to the traveller (`side`
 * `traveller`), who may have another card verified and ask again, and to the host (`host`), who may cancel or keep the event without it;
 * once each per failed hold. `amount` is in the minor unit of `currency`.
 */
export interface DepositHoldFailedNoticeBody {
  kind: 'deposit-hold-failed';
  accountId: string;
  bookingId: string;
  side: 'traveller' | 'host';
  amount: number;
  currency: string;
  lang: string;
}

/**
 * The welcome email (ADR 145), told to an account once its email is first verified and its passport given its welcome stamp, dated
 * `on` (`YYYY-MM-DD`): it says simply how Akoste works. Its id is the stamping's, which Accounts announced: an account owes one ever.
 * It is not a preference: it comes once, when the account starts.
 */
export interface WelcomeNoticeBody {
  kind: 'welcome';
  accountId: string;
  on: string;
  lang: string;
}

/**
 * A new version of the terms announced before it takes effect (terms, article 4.2), told to each open account: its version (`termsVersion`; `version` is the notice's own), and when
 * it takes effect (`effectiveAt`, an ISO instant). Owed once per version and account. It is not a preference: the terms bind the
 * account from that day.
 */
export interface TermsAnnouncedNoticeBody {
  kind: 'terms-announced';
  accountId: string;
  termsVersion: string;
  effectiveAt: string;
  lang: string;
}

/** What a decision of Moderation's was about: a message, a review, a listing or a passport photo (ADR 154). */
export type ModerationSubject = 'message' | 'review' | 'listing' | 'passport-photo';

/**
 * A decision on a report told to a person it concerns (ADR 154, DSA art. 16, 17 and 20). `role` says who they are: a `reporter` reads
 * the `outcome` only, and its `note` is null; the `owner` of the subject reads what was removed or suspended, the administrator's note
 * as the statement of reasons, and, for an upheld decision, until when (`appealUntil`) and how to appeal it, on the report `reportId`.
 * Owed once per decision and person. It is not a preference: the law owes it.
 */
export interface ModerationDecidedNoticeBody {
  kind: 'moderation-decided';
  accountId: string;
  role: 'reporter' | 'owner';
  reportId: string;
  subject: ModerationSubject;
  subjectId: string;
  outcome: 'upheld' | 'dismissed' | 'appeal-confirmed' | 'appeal-reversed';
  note: string | null;
  appealUntil: string | null;
  lang: string;
}

/**
 * An administrator suspended the account, with the reason given (`reason`), or reinstated it with a note (`reason` holds the note), at
 * `at` (ADR 154, P2B art. 4). Owed once per decision. It is not a preference.
 */
export interface AccountSuspensionNoticeBody {
  kind: 'account-suspended' | 'account-reinstated';
  accountId: string;
  reason: string;
  at: string;
  lang: string;
}

/**
 * An administrator reinstated a listing that moderation suspended, with a note, told to its host (ADR 154): the listing and its title,
 * the note, and when. Owed once per decision. It is not a preference.
 */
export interface ListingReinstatedNoticeBody {
  kind: 'listing-reinstated';
  hostId: string;
  listingId: string;
  title: string;
  note: string;
  at: string;
  lang: string;
}

/**
 * The IBAN the account is paid on directly changed, at `at`, an ISO instant, to one that ends in `ibanEnding` (ADR 156): told to the host
 * at every change, the first included. Its id is the change's, which Payments announced. It cannot be turned off: it is how a host sees
 * a change they did not make, before travellers pay to it.
 */
export interface BankDetailsChangedNoticeBody {
  kind: 'bank-details-changed';
  accountId: string;
  ibanEnding: string;
  at: string;
  lang: string;
}

/**
 * A refund made after the host's payout of `bookingId` is owed back by the host (ADR 161): `amount`, in the minor unit of `currency`, is
 * deducted from their next payouts, and `owed` is all they owe in the currency once it is counted. Told once per refund, under the id
 * Payments announced. It is not switched off by a preference: it says why the next payouts are lower.
 */
export interface HostDebtIncurredNoticeBody {
  kind: 'host-debt-incurred';
  accountId: string;
  bookingId: string;
  amount: number;
  currency: string;
  owed: number;
  lang: string;
}

/**
 * What a notice says, fixed when it is made: every attempt to deliver it sends this body under the notice's own id, so the
 * service recognises a repeat. The kind names which fields the body has.
 */
/**
 * A visit's guide is told in full by the server's voice (the guide-voice-ready storm, ADR 241), told to the member who wrote or revised
 * it: in the inbox and on their devices, never by email. `id` is the telling's, which Trips announced: it owes one notice ever. `title`
 * is the guide's, `steps` how many of its steps the voice tells, `guideUrl` the page where it plays.
 */
export interface GuideVoicedNoticeBody {
  kind: 'guide-voiced';
  accountId: string;
  /** The trip of the visit it guides; null for a guide of an entry of an agenda (ADR 243). */
  tripId: string | null;
  visitId: string;
  guideId: string;
  title: string;
  steps: number;
  guideUrl: string;
  lang: string;
}

/**
 * A member's reminder before a visit fell due (the storm visit-reminder-push): told on their devices only, never by email nor in the
 * inbox. `title` and `place` are the visit's, `time` its hour on its place's clocks, `minutes` how long before it the member asked to
 * be warned, `tripUrl` the page of the day.
 */
export interface VisitReminderNoticeBody {
  kind: 'visit-reminder';
  accountId: string;
  tripId: string;
  visitId: string;
  title: string;
  place: string | null;
  day: string;
  time: string;
  minutes: number;
  tripUrl: string;
  lang: string;
}

export type NoticeBody =
  | BookingNoticeBody
  | BookingLapsedNoticeBody
  | PaymentReminderNoticeBody
  | BookingCancelledNoticeBody
  | HostBookingCancelledNoticeBody
  | BookingWithdrawnNoticeBody
  | RequestOutcomeNoticeBody
  | MessageNoticeBody
  | EmailVerificationNoticeBody
  | CalendarConflictNoticeBody
  | OutsideCalendarNoticeBody
  | StayPaidNoticeBody
  | StayPaymentConfirmedNoticeBody
  | ArrivalInstructionsNoticeBody
  | AdministratorActingNoticeBody
  | SettingProposalNoticeBody
  | PasswordResetNoticeBody
  | TripInvitationNoticeBody
  | PasswordChangedNoticeBody
  | EmailChangedNoticeBody
  | MonthlyDonationInterruptedNoticeBody
  | InvoiceAwaitingHostNoticeBody
  | InvoiceIssuedNoticeBody
  | DepositHoldFailedNoticeBody
  | TellingGivenUpNoticeBody
  | FeatureReservationEndingNoticeBody
  | WelcomeNoticeBody
  | TermsAnnouncedNoticeBody
  | ModerationDecidedNoticeBody
  | AccountSuspensionNoticeBody
  | ListingReinstatedNoticeBody
  | BankDetailsChangedNoticeBody
  | HostDebtIncurredNoticeBody
  | GuideVoicedNoticeBody
  | VisitReminderNoticeBody;

/** A body without its language: what the rules decide, before the language of its recipient is asked for. */
export type WithoutLanguage<T> = T extends unknown ? Omit<T, 'lang'> : never;

/** The facts a notice is owed for: a body the rules have decided, whose language is still to be asked for. */
export type NoticeFacts = WithoutLanguage<NoticeBody>;

export type NoticeKind = NoticeBody['kind'];

/** A notice as it is kept: its body, and only its acceptance changes. */
export type NoticeSnapshot = NoticeBody & {
  id: string;
  acceptedAt: string | null;
  version: number;
};
