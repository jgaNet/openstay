import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in host declares the details their invoices are issued under: a name, an address, a registration number and a VAT number
 * when they have them, and a VAT mention. The values are the domain's to refuse (traveller invoices).
 */
export class DeclareInvoicingDetailsCommandEvent extends CommandEvent<{
  name: string;
  address: string;
  registrationNumber?: string | null;
  vatNumber?: string | null;
  vatMention?: string | null;
}> {}
