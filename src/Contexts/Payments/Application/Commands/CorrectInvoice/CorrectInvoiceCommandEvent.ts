import { CommandEvent } from '@Architecture/Domain';

/**
 * The traveller corrects to whom the invoice of their stay is addressed: a person or a company (`kind`), its name, its address and, if
 * they give one, its VAT number. The values are the domain's to refuse (traveller invoices).
 */
export class CorrectInvoiceCommandEvent extends CommandEvent<{
  bookingId: string;
  billedTo: { kind: string; name: string; address: string; vatNumber?: string | null };
}> {}
