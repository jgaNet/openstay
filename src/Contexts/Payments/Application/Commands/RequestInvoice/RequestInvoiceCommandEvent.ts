import { CommandEvent } from '@Architecture/Domain';

/**
 * The traveller asks for the invoice of their paid stay, addressed to whom they say: a person or a company (`kind`), its name, its
 * address and, if they give one, its VAT number. The values are the domain's to refuse (traveller invoices).
 */
export class RequestInvoiceCommandEvent extends CommandEvent<{
  bookingId: string;
  billedTo: { kind: string; name: string; address: string; vatNumber?: string | null };
}> {}
