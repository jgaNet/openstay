import { DomainEvent } from '@Architecture/Domain';

/** A host set the bank details they are paid on directly (ADR 72). `ibanChanged` is false when only the holder differs. */
export class BankDetailsSetEvent extends DomainEvent<{
  bankDetailsId: string;
  hostId: string;
  ibanChanged: boolean;
}> {}
