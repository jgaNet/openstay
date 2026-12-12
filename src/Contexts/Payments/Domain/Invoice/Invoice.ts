import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { InvoiceSeller } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';

import { CreditNoteIssuedEvent, InvoiceAwaitingHostEvent, InvoiceIssuedEvent } from './InvoiceEvents';
import { InvalidInvoiceAddressee } from './InvoiceExceptions';
import { InvoiceAddressee, InvoiceKind, InvoiceLine, InvoiceStatus, InvoiceStay } from './InvoiceReadModels';

export const MAX_ADDRESSEE_NAME = 120;
export const MAX_ADDRESSEE_ADDRESS = 400;
export const MAX_ADDRESSEE_VAT = 40;

/** The label of a credit note's line: what it takes back. */
export const REFUND_LINE = 'Refund';

/** A number of the host's sequence: its year and its rank in it, from 1, with no gap. */
export interface InvoiceSequence {
  year: number;
  number: number;
}

/** An invoice or a credit note as it is stored. */
export interface InvoiceSnapshot {
  id: string;
  kind: InvoiceKind;
  status: InvoiceStatus;
  bookingId: string;
  hostId: string;
  travellerId: string;
  /** The invoice a credit note takes back from; null for an invoice. */
  creditedInvoiceId: string | null;
  /** The refund a credit note is for; null for an invoice. One credit note per refund. */
  refundId: string | null;
  number: string | null;
  issuedAt: string | null;
  requestedAt: string;
  seller: InvoiceSeller | null;
  billedTo: InvoiceAddressee;
  stay: InvoiceStay;
  lines: InvoiceLine[];
  total: number;
  currency: string;
  version: number;
}

/** The number a document of the sequence prints: its year, then its rank on four digits (2026-0001). */
export const formatInvoiceNumber = ({ year, number }: InvoiceSequence): string =>
  `${year}-${String(number).padStart(4, '0')}`;

/**
 * The host's invoice to the traveller for a paid stay, or a credit note against it (traveller invoices). The host is the seller: the
 * invoice is issued in their name, under the details they declared, numbered in their own sequence for the year, and never changes once
 * issued. Asked for before the host declared their details, it waits for them. A refund that succeeds on an invoiced stay is a credit
 * note in the same sequence; the invoice itself is never changed.
 */
export class Invoice extends AggregateRoot {
  readonly #fields: Omit<InvoiceSnapshot, 'id' | 'version' | 'status' | 'number' | 'issuedAt' | 'seller'>;
  #status: InvoiceStatus;
  #number: string | null;
  #issuedAt: string | null;
  #seller: InvoiceSeller | null;

  private constructor(id: Id, snapshot: Omit<InvoiceSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    const { status, number, issuedAt, seller, ...fields } = snapshot;
    this.#fields = fields;
    this.#status = status;
    this.#number = number;
    this.#issuedAt = issuedAt;
    this.#seller = seller;
  }

  /**
   * The traveller asks for the invoice of their paid stay, addressed to whom they say. The addressee is checked here. With the host's
   * details and a number of their sequence it is issued at once and records `InvoiceIssued`; without, it waits for the host and records
   * `InvoiceAwaitingHost`.
   */
  static askFor(asked: {
    bookingId: string;
    hostId: string;
    travellerId: string;
    billedTo: unknown;
    stay: InvoiceStay;
    lines: InvoiceLine[];
    total: number;
    currency: string;
    seller: InvoiceSeller | null;
    sequence: InvoiceSequence | null;
    at: Date;
  }): IResult<Invoice> {
    const billedTo = parseAddressee(asked.billedTo);
    if (billedTo.isFailure()) return Result.fail(billedTo.error);

    const invoice = new Invoice(
      Id.generate(),
      {
        kind: 'invoice',
        status: 'awaiting-host',
        bookingId: asked.bookingId,
        hostId: asked.hostId,
        travellerId: asked.travellerId,
        creditedInvoiceId: null,
        refundId: null,
        number: null,
        issuedAt: null,
        requestedAt: asked.at.toISOString(),
        seller: null,
        billedTo: billedTo.data,
        stay: asked.stay,
        lines: asked.lines,
        total: asked.total,
        currency: asked.currency,
      },
      0,
    );
    if (asked.seller && asked.sequence) {
      invoice.#stamp(asked.seller, asked.sequence, asked.at);
      invoice.record(InvoiceIssuedEvent.set(invoice.#fact()));
    } else {
      invoice.record(
        InvoiceAwaitingHostEvent.set({
          invoiceId: invoice._id.value,
          bookingId: asked.bookingId,
          hostId: asked.hostId,
          travellerId: asked.travellerId,
        }),
      );
    }
    return Result.ok(invoice);
  }

  /**
   * A credit note against this invoice for a refund that succeeded: addressed as the invoice was, for the amount refunded. Issued at once
   * when the invoice is (in the host's sequence, with the host's details as they are now), recording `CreditNoteIssued`; waiting with the
   * invoice while it waits, recording nothing until `issueNoteWith`.
   */
  creditFor(refund: {
    refundId: string;
    amount: number;
    seller: InvoiceSeller | null;
    sequence: InvoiceSequence | null;
    at: Date;
  }): Invoice {
    const note = new Invoice(
      Id.generate(),
      {
        kind: 'credit-note',
        status: 'awaiting-host',
        bookingId: this.#fields.bookingId,
        hostId: this.#fields.hostId,
        travellerId: this.#fields.travellerId,
        creditedInvoiceId: this._id.value,
        refundId: refund.refundId,
        number: null,
        issuedAt: null,
        requestedAt: refund.at.toISOString(),
        seller: null,
        billedTo: this.#fields.billedTo,
        stay: this.#fields.stay,
        lines: [{ label: REFUND_LINE, amount: refund.amount }],
        total: refund.amount,
        currency: this.#fields.currency,
      },
      0,
    );
    if (this.#status === 'issued' && refund.seller && refund.sequence) {
      note.#stamp(refund.seller, refund.sequence, refund.at);
      note.record(CreditNoteIssuedEvent.set({ ...note.#fact(), creditedInvoiceId: this._id.value }));
    }
    return note;
  }

  /** Issues an invoice that waited for its host, under the details they declared and the next number of their sequence. Records `InvoiceIssued`. */
  issueWith(seller: InvoiceSeller, sequence: InvoiceSequence, at: Date): void {
    if (this.#fields.kind !== 'invoice' || this.#status === 'issued') return;
    this.#stamp(seller, sequence, at);
    this.record(InvoiceIssuedEvent.set(this.#fact()));
  }

  /** Issues a credit note that waited with its invoice, once the invoice is. Records `CreditNoteIssued`. */
  issueNoteWith(seller: InvoiceSeller, sequence: InvoiceSequence, at: Date): void {
    if (this.#fields.kind !== 'credit-note' || this.#status === 'issued') return;
    this.#stamp(seller, sequence, at);
    this.record(CreditNoteIssuedEvent.set({ ...this.#fact(), creditedInvoiceId: this.#fields.creditedInvoiceId! }));
  }

  #stamp(seller: InvoiceSeller, sequence: InvoiceSequence, at: Date): void {
    if (!Number.isInteger(sequence.number) || sequence.number < 1 || !Number.isInteger(sequence.year)) {
      throw new Error(`The sequence gave ${sequence.year}/${sequence.number}, which numbers nothing`);
    }
    this.#status = 'issued';
    this.#seller = { ...seller };
    this.#number = formatInvoiceNumber(sequence);
    this.#issuedAt = at.toISOString();
  }

  #fact() {
    return {
      invoiceId: this._id.value,
      bookingId: this.#fields.bookingId,
      hostId: this.#fields.hostId,
      travellerId: this.#fields.travellerId,
      number: this.#number!,
      total: this.#fields.total,
      currency: this.#fields.currency,
    };
  }

  /** Rebuilds a document from storage. It records nothing. */
  static fromSnapshot(snapshot: InvoiceSnapshot): Invoice {
    const { id, version, ...fields } = snapshot;
    if (fields.status === 'issued' && (fields.number === null || fields.seller === null || fields.issuedAt === null)) {
      throw new Error(`Stored invoice ${id} is issued without a number, a seller or a date`);
    }
    return new Invoice(new Id(id), fields, version);
  }

  get id(): string {
    return this._id.value;
  }

  get kind(): InvoiceKind {
    return this.#fields.kind;
  }

  get status(): InvoiceStatus {
    return this.#status;
  }

  get hostId(): string {
    return this.#fields.hostId;
  }

  get bookingId(): string {
    return this.#fields.bookingId;
  }

  toSnapshot(): InvoiceSnapshot {
    return {
      id: this._id.value,
      ...this.#fields,
      status: this.#status,
      number: this.#number,
      issuedAt: this.#issuedAt,
      seller: this.#seller,
      version: this.version,
    };
  }
}

const text = (raw: unknown, max: number): string | null =>
  typeof raw === 'string' && raw.trim() !== '' && raw.trim().length <= max ? raw.trim() : null;

/** Whom the traveller addresses the invoice to: a person or a company, a name, an address, a VAT number if they give one. */
export function parseAddressee(raw: unknown): IResult<InvoiceAddressee> {
  if (typeof raw !== 'object' || raw === null)
    return Result.fail(new InvalidInvoiceAddressee('whom it is addressed to'));
  const given = raw as Record<string, unknown>;
  if (given.kind !== 'person' && given.kind !== 'company') {
    return Result.fail(new InvalidInvoiceAddressee('a person or a company'));
  }
  const name = text(given.name, MAX_ADDRESSEE_NAME);
  if (name === null) return Result.fail(new InvalidInvoiceAddressee(`a name of 1 to ${MAX_ADDRESSEE_NAME} characters`));
  const address = text(given.address, MAX_ADDRESSEE_ADDRESS);
  if (address === null) {
    return Result.fail(new InvalidInvoiceAddressee(`an address of 1 to ${MAX_ADDRESSEE_ADDRESS} characters`));
  }
  let vatNumber: string | null = null;
  if (given.vatNumber !== undefined && given.vatNumber !== null && given.vatNumber !== '') {
    vatNumber = text(given.vatNumber, MAX_ADDRESSEE_VAT);
    if (vatNumber === null) {
      return Result.fail(new InvalidInvoiceAddressee(`a VAT number of at most ${MAX_ADDRESSEE_VAT} characters`));
    }
  }
  return Result.ok({ kind: given.kind, name, address, vatNumber });
}
