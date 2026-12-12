import { DomainEvent } from '@Architecture/Domain';

/** A host declared, or changed, the details their invoices are issued under: the seller's name, address and VAT mention (traveller invoices). */
export class InvoicingDetailsDeclaredEvent extends DomainEvent<{ invoicingDetailsId: string; hostId: string }> {}
