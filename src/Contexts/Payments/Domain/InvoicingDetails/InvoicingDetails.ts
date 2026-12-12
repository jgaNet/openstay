import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { InvoicingDetailsDeclaredEvent } from './InvoicingDetailsEvents';
import { InvalidInvoicingDetails } from './InvoicingDetailsExceptions';

export const MAX_SELLER_NAME = 120;
export const MAX_SELLER_ADDRESS = 400;
export const MAX_SELLER_NUMBER = 40;
export const MAX_VAT_MENTION = 200;

/** The VAT mention an invoice carries when the host chose none: the amounts are paid all taxes included, with no VAT on them. */
export const DEFAULT_VAT_MENTION = 'TVA non applicable';

/**
 * Who sells the stay, as an invoice prints it: the host's name (or business name), their address, a registration number and a VAT
 * number when they have them, and the VAT mention they chose. An invoice keeps a copy: a change later never changes an issued invoice.
 */
export interface InvoiceSeller {
  name: string;
  address: string;
  registrationNumber: string | null;
  vatNumber: string | null;
  vatMention: string;
}

/** A host's invoicing details as they are stored. */
export interface InvoicingDetailsSnapshot extends InvoiceSeller {
  id: string;
  hostId: string;
  /** When they were last declared, an ISO instant. */
  declaredAt: string;
  version: number;
}

/**
 * The details a host's invoices are issued under (traveller invoices): every host may declare them, a professional and a private host
 * alike, apart from the trader information shown on listings. A host has one set, which they change when they like; an invoice copies
 * them when it is issued, so a change reaches only the invoices issued after it.
 */
export class InvoicingDetails extends AggregateRoot {
  readonly #hostId: string;
  #seller: InvoiceSeller;
  #declaredAt: string;

  private constructor(id: Id, hostId: string, seller: InvoiceSeller, declaredAt: string, version: number) {
    super(id, version);
    this.#hostId = hostId;
    this.#seller = seller;
    this.#declaredAt = declaredAt;
  }

  /** A host's first declaration. The values are checked here; records `InvoicingDetailsDeclared`. */
  static declareFor(hostId: string, raw: Record<string, unknown>, at: Date): IResult<InvoicingDetails> {
    const seller = parseSeller(raw);
    if (seller.isFailure()) return Result.fail(seller.error);
    const details = new InvoicingDetails(Id.generate(), hostId, seller.data, at.toISOString(), 0);
    details.record(InvoicingDetailsDeclaredEvent.set({ invoicingDetailsId: details._id.value, hostId }));
    return Result.ok(details);
  }

  /** A host changes their details. Records `InvoicingDetailsDeclared` again: invoices waiting for the host may be issued now. */
  amend(raw: Record<string, unknown>, at: Date): IResult<undefined> {
    const seller = parseSeller(raw);
    if (seller.isFailure()) return Result.fail(seller.error);
    this.#seller = seller.data;
    this.#declaredAt = at.toISOString();
    this.record(InvoicingDetailsDeclaredEvent.set({ invoicingDetailsId: this._id.value, hostId: this.#hostId }));
    return Result.ok();
  }

  /** Rebuilds the details from storage; corrupted details are a programming error. */
  static fromSnapshot(snapshot: InvoicingDetailsSnapshot): InvoicingDetails {
    const { id, hostId, declaredAt, version, ...seller } = snapshot;
    const parsed = parseSeller({ ...seller });
    if (parsed.isFailure() || Number.isNaN(Date.parse(declaredAt))) {
      throw new Error(`Stored invoicing details ${id} are corrupted`);
    }
    return new InvoicingDetails(new Id(id), hostId, parsed.data, declaredAt, version);
  }

  get hostId(): string {
    return this.#hostId;
  }

  /** The seller an invoice issued now copies. */
  get seller(): InvoiceSeller {
    return { ...this.#seller };
  }

  toSnapshot(): InvoicingDetailsSnapshot {
    return {
      id: this._id.value,
      hostId: this.#hostId,
      ...this.#seller,
      declaredAt: this.#declaredAt,
      version: this.version,
    };
  }
}

const text = (raw: unknown, max: number): string | null =>
  typeof raw === 'string' && raw.trim() !== '' && raw.trim().length <= max ? raw.trim() : null;

const optional = (raw: unknown, max: number): { ok: boolean; value: string | null } => {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === ''))
    return { ok: true, value: null };
  const value = text(raw, max);
  return { ok: value !== null, value };
};

function parseSeller(raw: Record<string, unknown>): IResult<InvoiceSeller> {
  const name = text(raw.name, MAX_SELLER_NAME);
  if (name === null) return Result.fail(new InvalidInvoicingDetails(`a name of 1 to ${MAX_SELLER_NAME} characters`));
  const address = text(raw.address, MAX_SELLER_ADDRESS);
  if (address === null) {
    return Result.fail(new InvalidInvoicingDetails(`an address of 1 to ${MAX_SELLER_ADDRESS} characters`));
  }
  const registrationNumber = optional(raw.registrationNumber, MAX_SELLER_NUMBER);
  if (!registrationNumber.ok) {
    return Result.fail(new InvalidInvoicingDetails(`a registration number of at most ${MAX_SELLER_NUMBER} characters`));
  }
  const vatNumber = optional(raw.vatNumber, MAX_SELLER_NUMBER);
  if (!vatNumber.ok) {
    return Result.fail(new InvalidInvoicingDetails(`a VAT number of at most ${MAX_SELLER_NUMBER} characters`));
  }
  const mention = optional(raw.vatMention, MAX_VAT_MENTION);
  if (!mention.ok)
    return Result.fail(new InvalidInvoicingDetails(`a VAT mention of at most ${MAX_VAT_MENTION} characters`));
  return Result.ok({
    name,
    address,
    registrationNumber: registrationNumber.value,
    vatNumber: vatNumber.value,
    vatMention: mention.value ?? DEFAULT_VAT_MENTION,
  });
}
