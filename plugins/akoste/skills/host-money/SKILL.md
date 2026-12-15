---
name: host-money
description: Read a host's money on Akoste — payments of their bookings, payouts, earnings, statement, tourist tax — and act on it on the host's approval: declare a booking paid directly, confirm a traveller's transfer, refund part of a booking, set the bank details the host is paid on. Use when a host asks about payments, payouts, earnings, refunds or bank details.
---

Money moves only on the host's approval, granted on Akoste's page. You prepare, show the amounts, hand the
link, and act once the tool's answer says the approval was used; you never move money yourself.

## Reading

- One booking's payment: `get_booking_payment` (what it owes, where it stands, what was refunded, its
  dispute, its proof of transfer, and the `digest` that binds an approval to it as it stands now).
- The host's money: `get_my_payouts`, `get_my_earnings`, `get_my_statement`, `get_tourist_tax_collected`,
  `get_payout_account`, `get_payout_schedule` (`open_payout_account` and `set_payout_schedule` change them),
  `get_bank_details`. Amounts are in the minor unit of the currency: show them as money.

## Declaring a direct payment, confirming a transfer

1. `get_booking_payment` for the booking: it must be due (to declare it paid directly) or awaiting the host
   with a proof of transfer sent (to confirm the transfer). Show the amount.
2. `request_approval` with `operation` `"DeclarePaidDirectly"` or `"ConfirmTransfer"`, `intentionId` the
   booking's id, the payment's `digest` and an `expiresAt`; hand the host the `approveUrl`.
3. Once granted, `declare_paid_directly` or `confirm_transfer` with the `bookingId` and the `approvalId`.
   `contest_transfer` disputes a proof instead; it needs no approval but ask the host first.

## Refunding part of a paid booking

1. `preview_refund` with the booking and the amount (in cents): it answers what is still refundable, what
   would remain, and the `digest` bound to the amount and that state. Refused by name when the payment is
   not paid, the amount is not whole cents, or exceeds what is refundable: say which.
2. `request_approval` with `operation` `"RefundBooking"`, `intentionId` the booking's id, the digest, an
   `expiresAt` and `arguments` `{ amount, reason }` as previewed; the link. Granting refunds.
3. `refund_booking` with the `bookingId`, the `amount` and the `reason` as previewed, and the `approvalId`.
   Money leaves for good. `ApprovalMismatch` means a refund was decided in between: preview and ask again.

## Setting the bank details

The IBAN is read in clear by the host on Akoste's page before it is set; you never set it from the chat.

1. `propose_bank_details` with the IBAN and the holder: it stores the proposal (valid thirty minutes),
   answers it with its `id`, the details the host has now and the `digest`. An IBAN that is not one, or a
   holder out of bounds, is refused by name: ask the host for the right value.
2. `request_approval` with `operation` `"ApplyBankDetailsProposal"`, `intentionId` the proposal's id, the
   digest and an `expiresAt`; hand the host the link. On Akoste's page they read the proposal in clear.
3. Once granted, `set_bank_details` with the `proposalId` and the `approvalId`. `get_bank_details_proposal`
   reads a proposal by its id.

## Invoices and the tourist tax

A traveller may ask for the invoice of a paid stay; it is issued in the host's name, under the details the host
declared. `get_invoicing_details` reads them and `declare_invoicing_details` declares or changes them (a name, an
address, and optionally a registration number, a VAT number and the VAT mention): invoices that waited for them are
then issued. `get_issued_invoices` lists what was issued in the host's name. `declare_tourist_tax` sets what a listing
collects per guest and night where the city has no rule of its own.

Never ask for, repeat or store a card number, a password or a code: Akoste never needs one through you.
