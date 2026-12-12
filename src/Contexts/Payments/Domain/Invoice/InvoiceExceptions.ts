import { Exception } from '@Architecture/Domain';

/** Whom an invoice is addressed to: a person or a company, a name, an address and, if given, a VAT number. */
export class InvalidInvoiceAddressee extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'InvalidInvoiceAddressee',
      message: 'An invoice is addressed to a person or a company, with a name and an address that are valid',
      context: { reason },
    });
  }
}

/** A stay is invoiced once it is paid, by card or declared paid directly. */
export class StayNotPaid extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'StayNotPaid', message: 'A stay is invoiced once it is paid' });
  }
}

/** A free stay sells nothing, so it has no invoice. */
export class FreeStayNotInvoiced extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'FreeStayNotInvoiced', message: 'A free stay has no invoice' });
  }
}

/** A stay has one invoice: once asked for, it is never asked for again; a mistake is corrected by a credit note. */
export class InvoiceAlreadyRequested extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvoiceAlreadyRequested',
      message: 'The invoice of this stay was already asked for',
    });
  }
}

/** Only the traveller of the stay asks for its invoice. */
export class NotTheStayTraveller extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'NotTheStayTraveller',
      message: 'Only the traveller of the stay asks for its invoice',
    });
  }
}

/** An invoice wholly taken back by its credit notes has nothing left to correct. */
export class InvoiceFullyCredited extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvoiceFullyCredited',
      message: 'The invoice is wholly credited: nothing is left to correct',
    });
  }
}

/** A stay whose invoice nobody asked for has none to correct: it is asked for. */
export class NoInvoiceToCorrect extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'NoInvoiceToCorrect',
      message: 'The invoice of this stay was not asked for yet',
    });
  }
}
