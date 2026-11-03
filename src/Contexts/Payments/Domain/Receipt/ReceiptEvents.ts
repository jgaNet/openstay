import { DomainEvent } from '@Architecture/Domain';

import { ReceiptKind } from './ReceiptReadModels';

/**
 * A receipt was issued for a movement of a traveller's money that succeeded: its `number` is the one the counter gave in the transaction
 * that recorded the success, so the event is durable with the number (feature 46).
 */
export class ReceiptIssuedEvent extends DomainEvent<{
  receiptId: string;
  number: number;
  kind: ReceiptKind;
  bookingId: string;
  amount: number;
}> {}
