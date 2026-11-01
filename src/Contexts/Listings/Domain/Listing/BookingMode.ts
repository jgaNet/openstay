/**
 * How a listing's bookings are confirmed: `instant`, at once, as every booking was until request to book; or `request`, when
 * a traveller's booking is a request its host accepts or declines (ADR 8). A listing is `instant` until its host says otherwise.
 */
export enum BookingMode {
  INSTANT = 'instant',
  REQUEST = 'request',
}

export function isBookingMode(value: string): value is BookingMode {
  return Object.values(BookingMode).includes(value as BookingMode);
}
