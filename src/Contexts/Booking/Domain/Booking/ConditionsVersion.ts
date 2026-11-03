import { HouseRules, QuoteLine, QuoteNight } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** One version of a booking's conditions as it is stored: the dates, guests, lines, policy and house rules it was under. */
export interface ConditionsVersionSnapshot {
  /** From 1: the booking's own conditions, then one more for each change of dates. */
  version: number;
  /** When this version began, an ISO instant. */
  since: string;
  /** The account that brought this version: the traveller who booked, or the traveller who changed the dates. */
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  /** The price of each night of the stay under this version, before any discount: they add up to its nights line. */
  nightlyPrices: QuoteNight[];
  cancellationPolicy: string;
  houseRules: HouseRules;
}

/**
 * A version of a booking's conditions, a child entity of the Booking aggregate (ADR 28). It is written with the booking
 * and never changed: whatever the booking does afterwards, a version is kept as it was when it began.
 */
export class ConditionsVersion {
  readonly #snapshot: ConditionsVersionSnapshot;

  constructor(snapshot: ConditionsVersionSnapshot) {
    this.#snapshot = {
      ...snapshot,
      lines: snapshot.lines.map(line => ({ ...line })),
      nightlyPrices: snapshot.nightlyPrices.map(night => ({ ...night })),
      houseRules: { ...snapshot.houseRules },
    };
  }

  get version(): number {
    return this.#snapshot.version;
  }

  toSnapshot(): ConditionsVersionSnapshot {
    return {
      ...this.#snapshot,
      lines: this.#snapshot.lines.map(line => ({ ...line })),
      nightlyPrices: this.#snapshot.nightlyPrices.map(night => ({ ...night })),
      houseRules: { ...this.#snapshot.houseRules },
    };
  }
}
