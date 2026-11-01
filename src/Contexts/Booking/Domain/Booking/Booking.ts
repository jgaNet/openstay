import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import {
  IdempotencyKeyInvalid,
  ListingNotPublished,
  QuoteExpired,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';

/** One named amount of a booking, as the quote showed it: whom it is for and how much, in cents. */
export interface BookingLine {
  label: string;
  for: string;
  amount: number;
}

/** A booking's request: the quote it is made from, the listing's facts as they stand, and the traveller's key. */
export interface BookingRequest {
  quoteId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  stay: NightRange;
  guests: number;
  lines: BookingLine[];
  cancellationPolicy: string;
  quoteValidUntil: Date;
  listingPublished: boolean;
  idempotencyKey?: string;
  /** The moment the booking is made; the validity of the quote is judged at it. */
  at?: Date;
}

/** A booking as it is stored: plain values, the version it was read at, and its key when the traveller sent one. */
export interface BookingSnapshot {
  id: string;
  quoteId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: BookingLine[];
  total: number;
  cancellationPolicy: string;
  idempotencyKey?: string;
  createdAt: string;
  version: number;
}

/**
 * A stay a traveller booked from a valid quote, confirmed at once. It keeps everything the quote showed: the lines,
 * the total and the cancellation policy, whatever the listing says afterwards. Its nights are taken by the listing's
 * calendar in the same write (docs/adr/0006-booking-and-the-nights-it-takes.md); the booking itself never looks at them.
 */
export class Booking extends AggregateRoot {
  readonly #quoteId: string;
  readonly #listingId: string;
  readonly #hostId: string;
  readonly #travellerId: string;
  readonly #stay: NightRange;
  readonly #guests: number;
  readonly #lines: BookingLine[];
  readonly #cancellationPolicy: string;
  readonly #idempotencyKey?: string;
  readonly #createdAt: Date;

  private constructor(fields: {
    id: Id;
    version: number;
    quoteId: string;
    listingId: string;
    hostId: string;
    travellerId: string;
    stay: NightRange;
    guests: number;
    lines: BookingLine[];
    cancellationPolicy: string;
    idempotencyKey?: string;
    createdAt: Date;
  }) {
    super(fields.id, fields.version);
    this.#quoteId = fields.quoteId;
    this.#listingId = fields.listingId;
    this.#hostId = fields.hostId;
    this.#travellerId = fields.travellerId;
    this.#stay = fields.stay;
    this.#guests = fields.guests;
    this.#lines = fields.lines;
    this.#cancellationPolicy = fields.cancellationPolicy;
    this.#idempotencyKey = fields.idempotencyKey;
    this.#createdAt = fields.createdAt;
  }

  /**
   * Confirms a booking of a valid quote: the listing is published, the key (when sent) is usable, and the quote has not
   * stopped being valid at `at`. Its Id is generated here, and its confirmation is recorded.
   */
  static confirm({ at = new Date(), ...request }: BookingRequest): IResult<Booking> {
    const { quoteId, listingId, hostId, travellerId, stay, guests, lines, cancellationPolicy } = request;
    const { quoteValidUntil, listingPublished, idempotencyKey } = request;

    if (!listingPublished) return Result.fail(new ListingNotPublished({ listingId }));
    if (idempotencyKey !== undefined && !isUsableKey(idempotencyKey)) {
      return Result.fail(new IdempotencyKeyInvalid({ length: idempotencyKey.length }));
    }
    if (at.getTime() >= quoteValidUntil.getTime()) {
      return Result.fail(new QuoteExpired({ quoteId, validUntil: quoteValidUntil.toISOString() }));
    }

    const booking = new Booking({
      id: Id.generate(),
      version: 0,
      quoteId,
      listingId,
      hostId,
      travellerId,
      stay,
      guests,
      lines: lines.map(line => ({ ...line })),
      cancellationPolicy,
      idempotencyKey,
      createdAt: at,
    });
    booking.record(
      BookingConfirmedEvent.set({
        bookingId: booking.id.value,
        quoteId,
        listingId,
        hostId,
        travellerId,
        checkIn: stay.from,
        checkOut: stay.to,
      }),
    );
    return Result.ok(booking);
  }

  /** Rebuilds a booking from storage. Records nothing; corrupted storage is a programming error, so it throws. */
  static fromSnapshot(snapshot: BookingSnapshot): Booking {
    const stay = NightRange.from({ from: snapshot.checkIn, to: snapshot.checkOut });
    if (stay.isFailure()) throw stay.error;

    return new Booking({
      id: new Id(snapshot.id),
      version: snapshot.version,
      quoteId: snapshot.quoteId,
      listingId: snapshot.listingId,
      hostId: snapshot.hostId,
      travellerId: snapshot.travellerId,
      stay: stay.data,
      guests: snapshot.guests,
      lines: snapshot.lines,
      cancellationPolicy: snapshot.cancellationPolicy,
      idempotencyKey: snapshot.idempotencyKey,
      createdAt: new Date(snapshot.createdAt),
    });
  }

  toSnapshot(): BookingSnapshot {
    return {
      id: this.id.value,
      quoteId: this.#quoteId,
      listingId: this.#listingId,
      hostId: this.#hostId,
      travellerId: this.#travellerId,
      checkIn: this.#stay.from,
      checkOut: this.#stay.to,
      guests: this.#guests,
      lines: this.#lines.map(line => ({ ...line })),
      total: this.#lines.reduce((sum, line) => sum + line.amount, 0),
      cancellationPolicy: this.#cancellationPolicy,
      idempotencyKey: this.#idempotencyKey,
      createdAt: this.#createdAt.toISOString(),
      version: this.version,
    };
  }

  get id(): Id {
    return this._id;
  }

  get travellerId(): string {
    return this.#travellerId;
  }
}

function isUsableKey(key: string): boolean {
  return key.trim().length > 0 && key.length <= 255;
}
