/** The kinds of goal a journey keeps (ADR 195): booking a place first, and a second kind only once the first is measured. */
export const JOURNEY_KINDS = ['BookAccommodation'] as const;
export type JourneyKind = (typeof JOURNEY_KINDS)[number];

/** Whether a journey is still followed (`open`), or was given up on the person's word (`abandoned`), which cancels nothing. */
export const JOURNEY_STATUSES = ['open', 'abandoned'] as const;
export type JourneyStatus = (typeof JOURNEY_STATUSES)[number];

/** What a budget bounds, once the person said which: a night, or the whole stay. Until then it is `null`, and no price is compared. */
export const BUDGET_BASES = ['night', 'stay'] as const;
export type BudgetBasis = (typeof BUDGET_BASES)[number];

/** Where the person wants to stay, by the label they say it by, with its coordinates when someone knows them. */
export interface JourneyPlaceValue {
  label: string;
  latitude: number | null;
  longitude: number | null;
}

/** The nights wanted: from `checkIn` to `checkOut` (YYYY-MM-DD, the day of departure). */
export interface JourneyDatesValue {
  checkIn: string;
  checkOut: string;
}

/** Who travels: one adult or more, and any number of children. */
export interface JourneyPartyValue {
  adults: number;
  children: number;
}

/**
 * The budget, in the person's words: an amount in the minor unit of its currency, what it bounds once said (`null` until then), and
 * whether the fees are included, when said.
 */
export interface JourneyBudgetValue {
  amount: number;
  currency: string;
  basis: BudgetBasis | null;
  feesIncluded: boolean | null;
}

/** The constraints of a journey, each one missing until the person gives it. */
export interface JourneyConstraintsValue {
  place: JourneyPlaceValue | null;
  dates: JourneyDatesValue | null;
  party: JourneyPartyValue | null;
  budget: JourneyBudgetValue | null;
}

/** A place as a request gives it; each part is validated by the journey. */
export interface JourneyPlaceInput {
  label: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface JourneyDatesInput {
  checkIn: string;
  checkOut: string;
}

export interface JourneyPartyInput {
  adults: number;
  children?: number | null;
}

export interface JourneyBudgetInput {
  amount: number;
  currency: string;
  basis?: string | null;
  feesIncluded?: boolean | null;
}

/**
 * Constraints as a request gives them: a part left out is kept as it is, a part sent as `null` is cleared, a part sent replaces the
 * one kept, whole.
 */
export interface JourneyConstraintsInput {
  place?: JourneyPlaceInput | null;
  dates?: JourneyDatesInput | null;
  party?: JourneyPartyInput | null;
  budget?: JourneyBudgetInput | null;
}

/** A quote the journey noted: Booking's id for it, and the revision of the journey it was noted at. */
export interface JourneyQuoteNote {
  id: string;
  revision: number;
}

/** A journey as it is stored, at the version it was read at. */
export interface JourneySnapshot {
  id: string;
  version: number;
  kind: JourneyKind;
  ownerId: string;
  revision: number;
  status: JourneyStatus;
  constraints: JourneyConstraintsValue;
  /** The listing chosen, by Listings' id; null until one is. */
  listingId: string | null;
  /** The quote noted, by Booking's id, with the revision it was noted at; null until one is. */
  quote: JourneyQuoteNote | null;
  startedAt: string;
  changedAt: string;
}
