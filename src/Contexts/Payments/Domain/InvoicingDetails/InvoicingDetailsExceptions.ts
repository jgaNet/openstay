import { Exception } from '@Architecture/Domain';

/** The details an invoice is issued under: a name and an address, a VAT mention, and a registration and VAT number when given. */
export class InvalidInvoicingDetails extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'InvalidInvoicingDetails',
      message: 'Invoicing details hold a name, an address and a VAT mention that are valid',
      context: { reason },
    });
  }
}
