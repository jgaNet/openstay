import { DomainEvent } from '@Architecture/Domain';

/**
 * A receipt was issued for a movement of a traveller's money: its number (1 and up, with no gap, across OpenStay), its kind, the booking
 * it is for, the traveller, the amount in cents (positive for a refund too) and the moment the provider said it happened, as an ISO time.
 */
export class ReceiptIssuedEvent extends DomainEvent<{
  receiptId: string;
  number: number;
  kind: 'payment' | 'refund';
  bookingId: string;
  travellerId: string;
  amount: number;
  at: string;
}> {}
